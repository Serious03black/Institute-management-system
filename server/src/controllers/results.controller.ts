import { Response } from 'express';
import mongoose from 'mongoose';
import { AuthRequest } from '../middleware/auth';
import { ExamAttempt } from '../models/ExamAttempt';
import { ReexamAuthorization } from '../models/ReexamAuthorization';
import { PracticalEvaluation } from '../models/PracticalEvaluation';
import { ModuleResult } from '../models/ModuleResult';
import { Student } from '../models/Student';
import { Module } from '../models/Module';
import { Settings } from '../models/Settings';
import { writeAuditLog } from '../utils/auditLog';
import { evaluateObjective } from './exam.controller';

export const getPendingPractical = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const [attempts, total] = await Promise.all([
      ExamAttempt.find({
        attemptStatus: { $in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] },
        practicalEvaluationStatus: 'PENDING',
      })
        .populate('studentId', 'studentId personalInfo.name enrollment.courseTitleSnapshot')
        .populate('moduleId', 'title moduleId')
        .sort({ submissionTime: -1 })
        .skip(skip)
        .limit(Number(limit)),
      ExamAttempt.countDocuments({
        attemptStatus: { $in: ['SUBMITTED', 'AUTO_SUBMITTED'] },
        practicalEvaluationStatus: 'PENDING',
      }),
    ]);

    res.json({ success: true, data: attempts, total });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch pending practical evaluations' });
  }
};

export const submitPracticalEvaluation = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { attemptId } = req.params;
    const { questionEvaluations } = req.body;

    const attempt = await ExamAttempt.findOne(
      mongoose.Types.ObjectId.isValid(attemptId)
        ? { $or: [{ attemptId }, { _id: attemptId }] }
        : { attemptId }
    );
    if (!attempt) {
      res.status(404).json({ success: false, message: 'Attempt not found' });
      return;
    }
    if (attempt.practicalEvaluationStatus === 'COMPLETED') {
      res.status(400).json({ success: false, message: 'Practical evaluation already completed' });
      return;
    }

    const settings = await Settings.findOne({ key: 'APP_SETTINGS' });
    const practicalMaxPerQ = (settings?.exam?.practicalMaxMarks || 10); // per question

    // Validate marks
    let totalAwarded = 0;
    for (const qe of questionEvaluations) {
      if (qe.awardedMarks > practicalMaxPerQ || qe.awardedMarks < 0) {
        res.status(400).json({
          success: false,
          message: `Marks for question must be between 0 and ${practicalMaxPerQ}`,
        });
        return;
      }
      totalAwarded += qe.awardedMarks;
    }

    const existingEval = await PracticalEvaluation.findOne({ attemptId: attempt._id });
    if (existingEval && existingEval.status === 'COMPLETED') {
      res.status(400).json({ success: false, message: 'Evaluation already finalized' });
      return;
    }

    if (existingEval) {
      // Correction
      existingEval.correctionHistory.push({
        correctedBy: req.admin!.adminId,
        correctedAt: new Date(),
        reason: req.body.reason || 'Admin correction',
        previousMarks: existingEval.totalAwardedMarks,
        newMarks: totalAwarded,
      });
      existingEval.questionEvaluations = questionEvaluations;
      existingEval.totalAwardedMarks = totalAwarded;
      existingEval.evaluatedBy = req.admin!.adminId;
      existingEval.evaluatedAt = new Date();
      existingEval.status = 'COMPLETED';
      await existingEval.save();
    } else {
      // New evaluation
      const practicalQs = attempt.selectedQuestions.filter((q) => q.section === 'PRACTICAL');
      const enrichedQEs = questionEvaluations.map((qe: { questionId: string; isCorrect: boolean; awardedMarks: number; comment?: string }, idx: number) => ({
        ...qe,
        questionText: practicalQs[idx]?.questionText || '',
        submittedCode: attempt.answers.find((a) => a.questionId.toString() === qe.questionId)?.codeAnswer || '',
        maximumMarks: practicalMaxPerQ,
      }));

      await PracticalEvaluation.create({
        attemptId: attempt._id,
        studentId: attempt.studentId,
        moduleId: attempt.moduleId,
        questionEvaluations: enrichedQEs,
        totalAwardedMarks: totalAwarded,
        maximumMarks: settings?.exam?.practicalMaxMarks || 10,
        evaluatedBy: req.admin!.adminId,
        evaluatedAt: new Date(),
        status: 'COMPLETED',
      });
    }

    attempt.practicalEvaluationStatus = 'COMPLETED';
    await attempt.save();

    // Finalize module result
    await finalizeModuleResult(attempt._id.toString(), req.admin!.adminId);

    await writeAuditLog({
      actorId: req.admin!.adminId,
      action: 'PRACTICAL_EVALUATED',
      entityType: 'ExamAttempt',
      entityId: attempt.attemptId,
      newValues: { totalPracticalMarks: totalAwarded },
    });

    res.json({ success: true, message: 'Practical evaluation submitted and result finalized' });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to submit practical evaluation' });
  }
};

async function finalizeModuleResult(attemptMongoId: string, adminId: string): Promise<void> {
  const attempt = await ExamAttempt.findById(attemptMongoId);
  if (!attempt) return;

  const practEval = await PracticalEvaluation.findOne({ attemptId: attempt._id });
  const settings = await Settings.findOne({ key: 'APP_SETTINGS' });
  const passingMarks = settings?.exam?.passingMarks || 40;

  const objectiveMarks = attempt.objectiveEvaluation?.totalObjectiveMarks || 0;
  const practicalMarks = practEval?.totalAwardedMarks || 0;
  const totalMarks = objectiveMarks + practicalMarks;
  const maxObjective = (attempt.objectiveEvaluation?.totalObjectiveQuestions || 0) * 2;
  const maxPractical = settings?.exam?.practicalMaxMarks || 10;
  const maximumMarks = maxObjective + maxPractical;

  const status: 'PASS' | 'FAIL' = totalMarks >= passingMarks ? 'PASS' : 'FAIL';

  await ModuleResult.findOneAndUpdate(
    { studentId: attempt.studentId, moduleId: attempt.moduleId },
    {
      courseId: attempt.courseId,
      latestValidAttemptId: attempt._id,
      objectiveMarks,
      practicalMarks,
      totalMarks,
      maximumMarks,
      passingMarks,
      status,
      finalizedAt: new Date(),
      isArchivedFromCourseChange: false,
    },
    { upsert: true, new: true }
  );

  attempt.attemptStatus = 'EVALUATED';
  await attempt.save();

  await writeAuditLog({
    actorId: adminId,
    action: 'RESULT_FINALIZED',
    entityType: 'ModuleResult',
    entityId: `${attempt.studentId}-${attempt.moduleId}`,
    newValues: { totalMarks, status },
  });
}

export const getStudentResults = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { studentId } = req.params;
    const student = await Student.findOne({ studentId }).populate('enrollment.moduleIds', 'title moduleId');
    if (!student) {
      res.status(404).json({ success: false, message: 'Student not found' });
      return;
    }

    const results = await ModuleResult.find({ studentId: student._id })
      .populate('moduleId', 'title moduleId')
      .populate('courseId', 'title courseId')
      .populate('latestValidAttemptId');

    const allAttempts = await ExamAttempt.find({ studentId: student._id })
      .populate('moduleId', 'title moduleId')
      .sort({ createdAt: -1 });

    res.json({ success: true, data: { student, results, allAttempts } });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch results' });
  }
};

export const getAllResults = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { page = 1, limit = 20, status } = req.query;
    const skip = (Number(page) - 1) * Number(limit);
    const filter: Record<string, unknown> = { isArchivedFromCourseChange: { $ne: true } };
    if (status) filter.status = status;
    const [results, total] = await Promise.all([
      ModuleResult.find(filter)
        .populate('studentId', 'studentId personalInfo.name')
        .populate('moduleId', 'title moduleId')
        .populate('courseId', 'title courseId')
        .skip(skip)
        .limit(Number(limit))
        .sort({ finalizedAt: -1 }),
      ModuleResult.countDocuments(filter),
    ]);
    res.json({ success: true, data: results, total });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch results' });
  }
};

// Re-exam
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function autoFinalizeExpiredAttempt(studentId: mongoose.Types.ObjectId, moduleId: mongoose.Types.ObjectId) {
  const expired = await ExamAttempt.findOne({
    studentId,
    moduleId,
    attemptStatus: 'IN_PROGRESS',
    deadline: { $lte: new Date() },
  });
  if (expired) {
    expired.attemptStatus = 'AUTO_SUBMITTED';
    expired.submissionTime = expired.deadline;
    await expired.save();
    await evaluateObjective(expired._id.toString());
  }
}

export const getReexamEligible = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rawStudentId = typeof req.query.studentId === 'string' ? req.query.studentId.trim() : '';

    if (!rawStudentId) {
      res.status(400).json({ success: false, message: 'Student ID is required' });
      return;
    }

    const student = await Student.findOne({
      studentId: { $regex: new RegExp(`^${escapeRegex(rawStudentId)}$`, 'i') },
    })
      .populate('enrollment.courseId', 'title courseId')
      .populate('enrollment.moduleIds', 'title moduleId');

    if (!student) {
      res.status(404).json({ success: false, message: 'Student not found with this ID' });
      return;
    }

    const modules = await Promise.all(
      (student.enrollment.moduleIds || []).map(async (modRef) => {
        const mod = modRef as unknown as { _id: mongoose.Types.ObjectId; moduleId: string; title: string };
        await autoFinalizeExpiredAttempt(student._id as mongoose.Types.ObjectId, mod._id);

        const [result, latestAttempt, activeAttempt, pendingAuthorization, attemptCount] = await Promise.all([
          ModuleResult.findOne({ studentId: student._id, moduleId: mod._id }),
          ExamAttempt.findOne({
            studentId: student._id,
            moduleId: mod._id,
            attemptStatus: { $in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] },
          }).sort({ createdAt: -1 }),
          ExamAttempt.findOne({
            studentId: student._id,
            moduleId: mod._id,
            attemptStatus: 'IN_PROGRESS',
            deadline: { $gt: new Date() },
          }),
          ReexamAuthorization.findOne({
            studentId: student._id,
            moduleId: mod._id,
            status: 'PENDING',
          }).sort({ authorizedAt: -1 }),
          ExamAttempt.countDocuments({ studentId: student._id, moduleId: mod._id }),
        ]);

        const resultStatus: 'PASS' | 'FAIL' | 'PENDING_REVIEW' | 'NOT_ATTEMPTED' =
          result?.status || (latestAttempt ? 'PENDING_REVIEW' : 'NOT_ATTEMPTED');

        let ineligibleReason = '';
        if (student.status === 'CANCELLED') {
          ineligibleReason = 'Student enrollment is cancelled';
        } else if (activeAttempt) {
          ineligibleReason = 'An exam attempt is currently in progress';
        } else if (pendingAuthorization) {
          ineligibleReason = 'Re-exam authorization is already pending';
        } else if (!latestAttempt) {
          ineligibleReason = 'Student has not attempted the regular exam yet (already available on portal)';
        }

        return {
          module: {
            _id: mod._id,
            moduleId: mod.moduleId,
            title: mod.title,
          },
          resultStatus,
          totalMarks: result?.totalMarks ?? null,
          maximumMarks: result?.maximumMarks ?? null,
          passingMarks: result?.passingMarks ?? null,
          attemptCount,
          lastAttemptType: latestAttempt?.attemptType ?? null,
          lastAttemptStatus: latestAttempt?.attemptStatus ?? null,
          hasActiveAttempt: Boolean(activeAttempt),
          pendingAuthorization: pendingAuthorization || null,
          canAuthorize: !ineligibleReason,
          ineligibleReason: ineligibleReason || undefined,
        };
      })
    );

    res.json({ success: true, data: { student, modules } });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch student exam records' });
  }
};

export const createReexam = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { studentId, moduleId: moduleIdStr, reason } = req.body;

    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      res.status(400).json({ success: false, message: 'A reason is required to re-assign an exam' });
      return;
    }
    const cleanReason = reason.trim();

    const student = await Student.findOne({
      studentId: { $regex: new RegExp(`^${escapeRegex(String(studentId || '').trim())}$`, 'i') },
    });
    if (!student) {
      res.status(404).json({ success: false, message: 'Student not found' });
      return;
    }
    if (student.status === 'CANCELLED') {
      res.status(400).json({ success: false, message: 'Cannot re-assign exam for a cancelled student' });
      return;
    }

    const module = mongoose.isValidObjectId(moduleIdStr)
      ? await Module.findById(moduleIdStr)
      : await Module.findOne({ moduleId: moduleIdStr });
    if (!module) {
      res.status(404).json({ success: false, message: 'Module not found' });
      return;
    }

    const isEnrolled = student.enrollment.moduleIds.some((id) => id.toString() === module._id.toString());
    if (!isEnrolled) {
      res.status(400).json({ success: false, message: 'Student is not enrolled in this module' });
      return;
    }

    await autoFinalizeExpiredAttempt(student._id as mongoose.Types.ObjectId, module._id as mongoose.Types.ObjectId);

    // Check for active attempt
    const activeAttempt = await ExamAttempt.findOne({
      studentId: student._id,
      moduleId: module._id,
      attemptStatus: 'IN_PROGRESS',
      deadline: { $gt: new Date() },
    });
    if (activeAttempt) {
      res.status(409).json({ success: false, message: 'An active exam attempt is currently in progress' });
      return;
    }

    // Check for existing pending re-exam authorization
    const existingPending = await ReexamAuthorization.findOne({
      studentId: student._id,
      moduleId: module._id,
      status: 'PENDING',
    });
    if (existingPending) {
      res.status(409).json({ success: false, message: 'A re-exam authorization is already pending for this module' });
      return;
    }

    // Ensure student has completed at least one prior attempt (PASS, FAIL, or PENDING_REVIEW)
    const completedAttempt = await ExamAttempt.findOne({
      studentId: student._id,
      moduleId: module._id,
      attemptStatus: { $in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] },
    }).sort({ createdAt: -1 });

    if (!completedAttempt) {
      res.status(400).json({
        success: false,
        message: 'Student has not completed the regular exam for this module yet',
      });
      return;
    }

    const result = await ModuleResult.findOne({ studentId: student._id, moduleId: module._id });
    const previousResultStatus = result?.status || 'PENDING_REVIEW';

    const authorization = await ReexamAuthorization.create({
      studentId: student._id,
      moduleId: module._id,
      reason: cleanReason,
      authorizedBy: req.admin!.adminId,
      authorizedAt: new Date(),
      status: 'PENDING',
      previousResultStatus,
      previousScore: result?.totalMarks,
      previousMaxMarks: result?.maximumMarks,
    });

    await writeAuditLog({
      actorId: req.admin!.adminId,
      action: 'REEXAM_CREATED',
      entityType: 'ReexamAuthorization',
      entityId: authorization._id.toString(),
      reason: cleanReason,
      newValues: {
        studentId: student.studentId,
        moduleId: module.moduleId,
        previousResultStatus,
        reason: cleanReason,
      },
    });

    res.status(201).json({
      success: true,
      message: 'Re-exam authorized. Student can now start the re-exam from their portal.',
      data: authorization,
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to authorize re-exam' });
  }
};

export const getReexamAuthorizations = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { page = 1, limit = 15, status, studentId } = req.query;
    const skip = (Number(page) - 1) * Number(limit);
    const filter: Record<string, unknown> = {};

    if (status && typeof status === 'string') {
      filter.status = status;
    }
    if (studentId && typeof studentId === 'string' && studentId.trim()) {
      const student = await Student.findOne({
        studentId: { $regex: new RegExp(`^${escapeRegex(studentId.trim())}$`, 'i') },
      });
      if (!student) {
        res.json({ success: true, data: [], total: 0 });
        return;
      }
      filter.studentId = student._id;
    }

    const [items, total] = await Promise.all([
      ReexamAuthorization.find(filter)
        .populate('studentId', 'studentId personalInfo.name')
        .populate('moduleId', 'title moduleId')
        .sort({ authorizedAt: -1 })
        .skip(skip)
        .limit(Number(limit)),
      ReexamAuthorization.countDocuments(filter),
    ]);

    res.json({ success: true, data: items, total });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch re-exam authorizations' });
  }
};

export const cancelReexamAuthorization = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const authorization = await ReexamAuthorization.findById(req.params.id);
    if (!authorization) {
      res.status(404).json({ success: false, message: 'Re-exam authorization not found' });
      return;
    }
    if (authorization.status !== 'PENDING') {
      res.status(400).json({ success: false, message: 'Only pending authorizations can be cancelled' });
      return;
    }

    authorization.status = 'CANCELLED';
    await authorization.save();

    await writeAuditLog({
      actorId: req.admin!.adminId,
      action: 'REEXAM_CANCELLED',
      entityType: 'ReexamAuthorization',
      entityId: authorization._id.toString(),
    });

    res.json({ success: true, message: 'Re-exam authorization cancelled' });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to cancel re-exam authorization' });
  }
};
