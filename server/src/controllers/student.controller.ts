import mongoose from 'mongoose';
import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { Student } from '../models/Student';
import { Faculty } from '../models/Faculty';
import { Course } from '../models/Course';
import { Module } from '../models/Module';
import { Batch } from '../models/Batch';
import { ExamAttempt } from '../models/ExamAttempt';
import { ModuleResult } from '../models/ModuleResult';
import { PracticalEvaluation } from '../models/PracticalEvaluation';
import { ReexamAuthorization } from '../models/ReexamAuthorization';
import { ExamCredential } from '../models/ExamCredential';
import { writeAuditLog } from '../utils/auditLog';
import { generateStudentId } from '../utils/generators';
import { evaluateObjective } from './exam.controller';

export const createStudent = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { personalInfo, enrollment, fees } = req.body;

    if (!personalInfo || !enrollment) {
      res.status(400).json({ success: false, message: 'Personal info and enrollment data are required' });
      return;
    }

    if (!personalInfo.parentMobile) {
      personalInfo.parentMobile = personalInfo.mobile;
    }

    // Validate course exists (support both _id and courseId)
    const course = mongoose.isValidObjectId(enrollment.courseId)
      ? await Course.findById(enrollment.courseId)
      : await Course.findOne({ courseId: enrollment.courseId });
    if (!course) {
      res.status(400).json({ success: false, message: 'Selected course not found' });
      return;
    }

    const modules = await Module.find({ _id: { $in: enrollment.moduleIds } });
    if (modules.length === 0 && enrollment.moduleIds?.length > 0) {
      res.status(400).json({ success: false, message: 'Selected course modules not found' });
      return;
    }

    // Validate faculty exists (support both _id and facultyId)
    const faculty = mongoose.isValidObjectId(enrollment.facultyId)
      ? await Faculty.findById(enrollment.facultyId)
      : await Faculty.findOne({ facultyId: enrollment.facultyId });
    if (!faculty) {
      res.status(400).json({ success: false, message: 'Selected faculty not found' });
      return;
    }

    // Validate batch if provided
    if (enrollment.batchId) {
      const batch = await Batch.findById(enrollment.batchId);
      if (!batch) {
        res.status(400).json({ success: false, message: 'Batch not found' });
        return;
      }
    }

    // Generate unique student ID
    let studentId = generateStudentId();
    while (await Student.findOne({ studentId })) {
      studentId = generateStudentId();
    }

    const student = await Student.create({
      studentId,
      personalInfo,
      enrollment: {
        ...enrollment,
        courseId: course._id,
        facultyId: faculty._id,
        courseTitleSnapshot: course.title,
        moduleSnapshots: modules.map((m) => ({ moduleId: m._id, title: m.title })),
        facultyNameSnapshot: faculty.name,
      },
      fees: { registrationFee: fees?.registrationFee ?? 100, courseFee: fees?.courseFee ?? 0 },
      status: 'CURRENT',
    });

    await writeAuditLog({
      actorId: req.admin!.adminId,
      action: 'STUDENT_CREATED',
      entityType: 'Student',
      entityId: student.studentId,
      newValues: { studentId: student.studentId, name: personalInfo.name, courseId: enrollment.courseId },
    });

    res.status(201).json({ success: true, data: student, message: `Student registered with ID: ${studentId}` });
  } catch (err: unknown) {
    const error = err as { code?: number; message?: string };
    if (error.code === 11000) {
      res.status(409).json({ success: false, message: 'Student ID conflict, please retry' });
    } else {
      res.status(500).json({ success: false, message: error.message || 'Failed to create student' });
    }
  }
};

export const getStudents = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      page = 1, limit = 20, status, courseId, search, batchType, facultyId,
    } = req.query;

    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;
    if (courseId) filter['enrollment.courseId'] = courseId;
    if (batchType) filter['enrollment.batchType'] = batchType;
    if (facultyId) filter['enrollment.facultyId'] = facultyId;
    if (search) {
      filter.$or = [
        { studentId: { $regex: search, $options: 'i' } },
        { 'personalInfo.name': { $regex: search, $options: 'i' } },
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [students, total] = await Promise.all([
      Student.find(filter)
        .populate('enrollment.courseId', 'title courseId')
        .populate('enrollment.moduleIds', 'title moduleId')
        .populate('enrollment.facultyId', 'name facultyId')
        .populate('enrollment.batchId', 'batchType startTime endTime')
        .skip(skip)
        .limit(Number(limit))
        .sort({ createdAt: -1 }),
      Student.countDocuments(filter),
    ]);

    res.json({ success: true, data: students, total, page: Number(page), limit: Number(limit) });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch students' });
  }
};

export const getStudent = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const student = await Student.findOne({ studentId: req.params.id })
      .populate('enrollment.courseId', 'title courseId')
      .populate('enrollment.moduleIds', 'title moduleId')
      .populate('enrollment.facultyId', 'name facultyId')
      .populate('enrollment.batchId', 'batchType startTime endTime');
    if (!student) {
      res.status(404).json({ success: false, message: 'Student not found' });
      return;
    }
    res.json({ success: true, data: student });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to fetch student' });
  }
};

export const updateStudent = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { reason, changes } = req.body;
    if (!reason) {
      res.status(400).json({ success: false, message: 'A reason is required for editing student information' });
      return;
    }
    const student = await Student.findOne({ studentId: req.params.id });
    if (!student) {
      res.status(404).json({ success: false, message: 'Student not found' });
      return;
    }
    const previousValues = JSON.parse(JSON.stringify(student.toObject()));

    // Apply allowed changes
    const allowed = ['personalInfo', 'fees', 'enrollment'];
    for (const key of allowed) {
      if (changes[key]) {
        if (key === 'personalInfo') Object.assign(student.personalInfo, changes.personalInfo);
        if (key === 'fees') Object.assign(student.fees, changes.fees);
        if (key === 'enrollment') Object.assign(student.enrollment, changes.enrollment);
      }
    }

    await student.save();

    await writeAuditLog({
      actorId: req.admin!.adminId,
      action: 'STUDENT_UPDATED',
      entityType: 'Student',
      entityId: student.studentId,
      previousValues,
      newValues: changes,
      reason,
    });

    res.json({ success: true, data: student, message: 'Student updated successfully' });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to update student' });
  }
};

export const cancelStudent = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { reason, cancellationDate } = req.body;
    if (!reason) {
      res.status(400).json({ success: false, message: 'Cancellation reason is required' });
      return;
    }
    const student = await Student.findOne({ studentId: req.params.id });
    if (!student) {
      res.status(404).json({ success: false, message: 'Student not found' });
      return;
    }
    if (student.status === 'CANCELLED') {
      res.status(400).json({ success: false, message: 'Student is already cancelled' });
      return;
    }

    student.status = 'CANCELLED';
    student.cancellationDetails = {
      cancelledAt: cancellationDate ? new Date(cancellationDate) : new Date(),
      reason,
      cancelledBy: req.admin!.adminId,
    };
    await student.save();

    await writeAuditLog({
      actorId: req.admin!.adminId,
      action: 'STUDENT_CANCELLED',
      entityType: 'Student',
      entityId: student.studentId,
      newValues: { reason, cancelledAt: student.cancellationDetails.cancelledAt },
      reason,
    });

    res.json({ success: true, message: 'Student cancelled successfully', data: student });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to cancel student' });
  }
};

// ===================== COURSE CHANGE & COMMON MODULE CARRY-OVER =====================

const normalizeModuleTitle = (title: string): string =>
  title.trim().toLowerCase().replace(/\s+/g, ' ');

async function autoFinalizeExpiredForStudent(studentId: mongoose.Types.ObjectId): Promise<void> {
  const expiredAttempts = await ExamAttempt.find({
    studentId,
    attemptStatus: 'IN_PROGRESS',
    deadline: { $lte: new Date() },
  });
  for (const expired of expiredAttempts) {
    expired.attemptStatus = 'AUTO_SUBMITTED';
    expired.submissionTime = expired.deadline;
    await expired.save();
    await evaluateObjective(expired._id.toString());
  }
}

async function analyzeCourseTransition(
  student: InstanceType<typeof Student>,
  newCourseIdInput: string
) {
  const newCourse = (
    mongoose.isValidObjectId(newCourseIdInput)
      ? await Course.findById(newCourseIdInput)
      : await Course.findOne({ courseId: newCourseIdInput })
  );
  if (!newCourse) {
    return { error: { status: 404, message: 'Target course not found' } };
  }

  await autoFinalizeExpiredForStudent(student._id as mongoose.Types.ObjectId);

  const activeAttempt = await ExamAttempt.findOne({
    studentId: student._id,
    attemptStatus: 'IN_PROGRESS',
    deadline: { $gt: new Date() },
  });

  const [newModules, oldEnrolledModules, allAttempts, allResults] = await Promise.all([
    Module.find({ _id: { $in: newCourse.moduleIds }, status: 'ACTIVE' }),
    Module.find({ _id: { $in: student.enrollment.moduleIds } }),
    ExamAttempt.find({
      studentId: student._id,
      attemptStatus: { $in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] },
    })
      .populate('moduleId', 'title moduleId')
      .sort({ createdAt: -1 }),
    ModuleResult.find({ studentId: student._id }).populate('moduleId', 'title moduleId'),
  ]);

  // Build lookup maps for modules the student has already attempted or enrolled in
  const latestAttemptByModId = new Map<string, (typeof allAttempts)[0]>();
  for (const att of allAttempts) {
    const modObj = att.moduleId as unknown as { _id: mongoose.Types.ObjectId; moduleId: string; title: string } | null;
    const modIdStr = modObj?._id?.toString() || att.moduleId?.toString();
    if (modIdStr && !latestAttemptByModId.has(modIdStr)) {
      latestAttemptByModId.set(modIdStr, att);
    }
  }

  const resultByModId = new Map<string, (typeof allResults)[0]>();
  for (const resItem of allResults) {
    const modObj = resItem.moduleId as unknown as { _id: mongoose.Types.ObjectId } | null;
    const modIdStr = modObj?._id?.toString() || resItem.moduleId?.toString();
    if (modIdStr) {
      resultByModId.set(modIdStr, resItem);
    }
  }

  // Candidate source modules: current enrollment first, then any module with an attempt/result
  const candidateModules: { _id: mongoose.Types.ObjectId; moduleId: string; title: string }[] = [];
  const seenCandidateIds = new Set<string>();

  for (const m of oldEnrolledModules) {
    const idStr = m._id.toString();
    if (!seenCandidateIds.has(idStr)) {
      seenCandidateIds.add(idStr);
      candidateModules.push({ _id: m._id as mongoose.Types.ObjectId, moduleId: m.moduleId, title: m.title });
    }
  }
  for (const att of allAttempts) {
    const m = att.moduleId as unknown as { _id: mongoose.Types.ObjectId; moduleId: string; title: string } | null;
    if (m && m._id && !seenCandidateIds.has(m._id.toString())) {
      seenCandidateIds.add(m._id.toString());
      candidateModules.push({ _id: m._id, moduleId: m.moduleId, title: m.title });
    }
  }

  const matchedOldModuleIds = new Set<string>();

  const moduleAnalysis = newModules.map((newMod) => {
    const newModIdStr = newMod._id.toString();
    const normNewTitle = normalizeModuleTitle(newMod.title);

    // 1. Exact ID match
    let matchedOld = candidateModules.find((c) => c._id.toString() === newModIdStr) || null;
    // 2. Normalized title match (prefer one with an exam record)
    if (!matchedOld) {
      const titleMatches = candidateModules.filter((c) => normalizeModuleTitle(c.title) === normNewTitle);
      matchedOld =
        titleMatches.find(
          (c) => latestAttemptByModId.has(c._id.toString()) || resultByModId.has(c._id.toString())
        ) ||
        titleMatches[0] ||
        null;
    }

    const oldAttempt = matchedOld ? latestAttemptByModId.get(matchedOld._id.toString()) : undefined;
    const oldResult = matchedOld ? resultByModId.get(matchedOld._id.toString()) : undefined;
    const hasExamRecord = Boolean(oldAttempt || oldResult);

    if (matchedOld) {
      matchedOldModuleIds.add(matchedOld._id.toString());
    }

    let matchType: 'EXACT_MODULE' | 'COMMON_TITLE_CARRY_OVER' | 'COMMON_TITLE_NOT_ATTEMPTED' | 'NEW_MODULE' =
      'NEW_MODULE';
    if (matchedOld) {
      if (matchedOld._id.toString() === newModIdStr) {
        matchType = 'EXACT_MODULE';
      } else if (hasExamRecord) {
        matchType = 'COMMON_TITLE_CARRY_OVER';
      } else {
        matchType = 'COMMON_TITLE_NOT_ATTEMPTED';
      }
    }

    return {
      newModule: {
        _id: newMod._id.toString(),
        moduleId: newMod.moduleId,
        title: newMod.title,
      },
      matchType,
      matchedOldModule: matchedOld
        ? {
            _id: matchedOld._id.toString(),
            moduleId: matchedOld.moduleId,
            title: matchedOld.title,
          }
        : null,
      hasExamRecord,
      carriedOverResult: hasExamRecord
        ? {
            status: oldResult?.status || 'PENDING_REVIEW',
            totalMarks: oldResult?.totalMarks ?? oldAttempt?.objectiveEvaluation?.totalObjectiveMarks ?? null,
            maximumMarks: oldResult?.maximumMarks ?? null,
            passingMarks: oldResult?.passingMarks ?? null,
            attemptId: oldAttempt?.attemptId ?? null,
            attemptStatus: oldAttempt?.attemptStatus ?? null,
          }
        : null,
    };
  });

  const droppedModules = oldEnrolledModules
    .filter((m) => !matchedOldModuleIds.has(m._id.toString()))
    .map((m) => {
      const att = latestAttemptByModId.get(m._id.toString());
      const resItem = resultByModId.get(m._id.toString());
      return {
        _id: m._id.toString(),
        moduleId: m.moduleId,
        title: m.title,
        hasExamRecord: Boolean(att || resItem),
        resultStatus: resItem?.status || (att ? 'PENDING_REVIEW' : null),
        totalMarks: resItem?.totalMarks ?? null,
        maximumMarks: resItem?.maximumMarks ?? null,
      };
    });

  return {
    newCourse,
    newModules,
    hasActiveAttempt: Boolean(activeAttempt),
    moduleAnalysis,
    droppedModules,
  };
}

export const previewCourseChange = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const newCourseId = typeof req.query.newCourseId === 'string' ? req.query.newCourseId.trim() : '';
    if (!newCourseId) {
      res.status(400).json({ success: false, message: 'newCourseId query parameter is required' });
      return;
    }

    const student = await Student.findOne({ studentId: req.params.id });
    if (!student) {
      res.status(404).json({ success: false, message: 'Student not found' });
      return;
    }

    const analysis = await analyzeCourseTransition(student, newCourseId);
    if ('error' in analysis && analysis.error) {
      res.status(analysis.error.status).json({ success: false, message: analysis.error.message });
      return;
    }

    res.json({
      success: true,
      data: {
        newCourse: {
          _id: analysis.newCourse._id,
          courseId: analysis.newCourse.courseId,
          title: analysis.newCourse.title,
        },
        hasActiveAttempt: analysis.hasActiveAttempt,
        moduleAnalysis: analysis.moduleAnalysis,
        droppedModules: analysis.droppedModules,
      },
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to preview course change' });
  }
};

export const changeStudentCourse = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      newCourseId,
      moduleIds: requestedModuleIds,
      facultyId,
      courseFee,
      courseDuration,
      reason,
      carryOverModuleIds,
    } = req.body;

    if (!reason || typeof reason !== 'string' || !reason.trim()) {
      res.status(400).json({ success: false, message: 'A reason is required to change a student course' });
      return;
    }
    if (!newCourseId) {
      res.status(400).json({ success: false, message: 'Target course is required' });
      return;
    }

    const student = await Student.findOne({ studentId: req.params.id });
    if (!student) {
      res.status(404).json({ success: false, message: 'Student not found' });
      return;
    }
    if (student.status === 'CANCELLED') {
      res.status(400).json({ success: false, message: 'Cannot change course for a cancelled student' });
      return;
    }

    const analysis = await analyzeCourseTransition(student, String(newCourseId));
    if ('error' in analysis && analysis.error) {
      res.status(analysis.error.status).json({ success: false, message: analysis.error.message });
      return;
    }

    const { newCourse, newModules, hasActiveAttempt, moduleAnalysis, droppedModules } = analysis;

    if (newCourse.status !== 'ACTIVE') {
      res.status(400).json({ success: false, message: 'Target course is inactive' });
      return;
    }
    if (newCourse._id.toString() === student.enrollment.courseId.toString()) {
      res.status(400).json({ success: false, message: 'Student is already enrolled in this course' });
      return;
    }
    if (hasActiveAttempt) {
      res.status(409).json({
        success: false,
        message: 'Student currently has an active exam in progress. Please wait until it is submitted before changing course.',
      });
      return;
    }

    // Determine selected modules from the target course
    const targetModules =
      Array.isArray(requestedModuleIds) && requestedModuleIds.length > 0
        ? newModules.filter((m) => requestedModuleIds.includes(m._id.toString()))
        : newModules;

    if (targetModules.length === 0) {
      res.status(400).json({ success: false, message: 'At least one module must be selected for the new course' });
      return;
    }

    // Optional faculty change
    let nextFacultyId = student.enrollment.facultyId;
    let nextFacultyName = student.enrollment.facultyNameSnapshot;
    if (facultyId) {
      const faculty = mongoose.isValidObjectId(facultyId)
        ? await Faculty.findById(facultyId)
        : await Faculty.findOne({ facultyId });
      if (!faculty) {
        res.status(400).json({ success: false, message: 'Selected faculty not found' });
        return;
      }
      nextFacultyId = faculty._id as mongoose.Types.ObjectId;
      nextFacultyName = faculty.name;
    }

    const oldCourseId = student.enrollment.courseId;
    const oldCourseTitle = student.enrollment.courseTitleSnapshot;
    const targetModuleIdSet = new Set(targetModules.map((m) => m._id.toString()));

    const allowCarryOverSet = Array.isArray(carryOverModuleIds)
      ? new Set(carryOverModuleIds.map(String))
      : null; // null means carry over all matched common modules with exam records

    const carriedOverHistory: NonNullable<typeof student.courseHistory>[number]['carriedOverModules'] = [];
    const carriedOverOldIds = new Set<string>();

    // Carry over exam attempts and results for common modules
    for (const item of moduleAnalysis) {
      if (!targetModuleIdSet.has(item.newModule._id)) continue;
      if (!item.hasExamRecord || !item.matchedOldModule) continue;
      if (allowCarryOverSet && !allowCarryOverSet.has(item.newModule._id)) continue;

      const oldModObjId = new mongoose.Types.ObjectId(item.matchedOldModule._id);
      const newModObjId = new mongoose.Types.ObjectId(item.newModule._id);
      carriedOverOldIds.add(item.matchedOldModule._id);

      if (item.matchedOldModule._id !== item.newModule._id) {
        await ExamAttempt.updateMany(
          { studentId: student._id, moduleId: oldModObjId },
          {
            $set: {
              courseId: newCourse._id,
              moduleId: newModObjId,
              carriedOverFrom: {
                courseId: oldCourseId,
                courseTitle: oldCourseTitle,
                moduleId: oldModObjId,
                moduleTitle: item.matchedOldModule.title,
                migratedAt: new Date(),
              },
            },
          }
        );

        await PracticalEvaluation.updateMany(
          { studentId: student._id, moduleId: oldModObjId },
          { $set: { moduleId: newModObjId } }
        );

        await ReexamAuthorization.updateMany(
          { studentId: student._id, moduleId: oldModObjId },
          { $set: { moduleId: newModObjId } }
        );

        // Migrate ModuleResult safely without violating unique index (studentId + moduleId)
        const oldResult = await ModuleResult.findOne({ studentId: student._id, moduleId: oldModObjId });
        if (oldResult) {
          await ModuleResult.deleteMany({
            studentId: student._id,
            moduleId: newModObjId,
            _id: { $ne: oldResult._id },
          });
          oldResult.courseId = newCourse._id as mongoose.Types.ObjectId;
          oldResult.moduleId = newModObjId;
          oldResult.isArchivedFromCourseChange = false;
          oldResult.carriedOverFromCourseTitle = oldCourseTitle;
          await oldResult.save();
        }
      } else {
        await ModuleResult.updateMany(
          { studentId: student._id, moduleId: newModObjId },
          {
            $set: {
              courseId: newCourse._id,
              isArchivedFromCourseChange: false,
            },
          }
        );
      }

      carriedOverHistory.push({
        oldModuleId: oldModObjId,
        oldModuleTitle: item.matchedOldModule.title,
        newModuleId: newModObjId,
        newModuleTitle: item.newModule.title,
        attemptId: item.carriedOverResult?.attemptId || undefined,
        totalMarks: item.carriedOverResult?.totalMarks ?? undefined,
        maximumMarks: item.carriedOverResult?.maximumMarks ?? undefined,
        status: item.carriedOverResult?.status || undefined,
      });
    }

    // Archive dropped old modules (results & pending re-exams)
    const droppedHistory: NonNullable<typeof student.courseHistory>[number]['droppedModules'] = [];
    for (const d of droppedModules) {
      if (!carriedOverOldIds.has(d._id)) {
        const droppedObjId = new mongoose.Types.ObjectId(d._id);
        await ModuleResult.updateMany(
          { studentId: student._id, moduleId: droppedObjId },
          { $set: { isArchivedFromCourseChange: true } }
        );
        await ReexamAuthorization.updateMany(
          { studentId: student._id, moduleId: droppedObjId, status: 'PENDING' },
          { $set: { status: 'CANCELLED' } }
        );
        droppedHistory.push({
          moduleId: droppedObjId,
          title: d.title,
        });
      }
    }

    const previousValues = {
      courseId: oldCourseId,
      courseTitle: oldCourseTitle,
      moduleIds: student.enrollment.moduleIds,
      moduleSnapshots: student.enrollment.moduleSnapshots,
      courseFee: student.fees.courseFee,
      courseDuration: student.enrollment.courseDuration,
    };

    // Update student enrollment
    student.enrollment.courseId = newCourse._id as mongoose.Types.ObjectId;
    student.enrollment.courseTitleSnapshot = newCourse.title;
    student.enrollment.moduleIds = targetModules.map((m) => m._id as mongoose.Types.ObjectId);
    student.enrollment.moduleSnapshots = targetModules.map((m) => ({
      moduleId: m._id as mongoose.Types.ObjectId,
      title: m.title,
    }));
    student.enrollment.facultyId = nextFacultyId;
    student.enrollment.facultyNameSnapshot = nextFacultyName;
    if (courseDuration) student.enrollment.courseDuration = String(courseDuration);
    if (courseFee !== undefined && courseFee !== null && !Number.isNaN(Number(courseFee))) {
      student.fees.courseFee = Number(courseFee);
    }

    // If student was COMPLETED but now has unattempted modules in new course, restore status to CURRENT
    const completedModCount = await ExamAttempt.distinct('moduleId', {
      studentId: student._id,
      moduleId: { $in: student.enrollment.moduleIds },
      attemptStatus: { $in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] },
    });
    if (student.status === 'COMPLETED' && completedModCount.length < targetModules.length) {
      student.status = 'CURRENT';
      student.completionDetails = undefined;
    }

    if (!student.courseHistory) student.courseHistory = [];
    student.courseHistory.push({
      fromCourseId: oldCourseId,
      fromCourseTitle: oldCourseTitle,
      toCourseId: newCourse._id as mongoose.Types.ObjectId,
      toCourseTitle: newCourse.title,
      changedAt: new Date(),
      changedBy: req.admin!.adminId,
      reason: reason.trim(),
      carriedOverModules: carriedOverHistory,
      droppedModules: droppedHistory,
    });

    await student.save();

    // Sync exam credential allowed modules if credentials exist
    await ExamCredential.updateOne(
      { studentId: student._id },
      { $set: { allowedModuleIds: student.enrollment.moduleIds } }
    );

    await writeAuditLog({
      actorId: req.admin!.adminId,
      action: 'STUDENT_COURSE_CHANGED',
      entityType: 'Student',
      entityId: student.studentId,
      previousValues,
      newValues: {
        courseId: newCourse._id,
        courseTitle: newCourse.title,
        carriedOverCount: carriedOverHistory.length,
        carriedOverModules: carriedOverHistory.map((c) => `${c.oldModuleTitle} -> ${c.newModuleTitle}`),
      },
      reason: reason.trim(),
    });

    const updated = await Student.findById(student._id)
      .populate('enrollment.courseId', 'title courseId')
      .populate('enrollment.moduleIds', 'title moduleId')
      .populate('enrollment.facultyId', 'name facultyId')
      .populate('enrollment.batchId', 'batchType startTime endTime');

    res.json({
      success: true,
      message:
        carriedOverHistory.length > 0
          ? `Course changed to ${newCourse.title}. ${carriedOverHistory.length} common module exam(s) carried over.`
          : `Course changed to ${newCourse.title}.`,
      data: {
        student: updated,
        carriedOverCount: carriedOverHistory.length,
        carriedOverModules: carriedOverHistory,
      },
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to change student course' });
  }
};
