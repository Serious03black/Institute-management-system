import React, { useState, useEffect } from 'react';
import { CheckCircle, AlertTriangle, RefreshCw, BookOpen } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Badge, Spinner } from '../../components/ui/Cards';
import { Input, Select } from '../../components/ui/Input';
import type { Student, Course, Faculty, CourseChangePreview } from '../../types';
import api from '../../services/api';
import toast from 'react-hot-toast';

export function ChangeCourseModal({
  student,
  courses,
  faculties,
  onClose,
  onSuccess,
}: {
  student: Student;
  courses: Course[];
  faculties: Faculty[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const currentCourseId =
    typeof student.enrollment?.courseId === 'object'
      ? student.enrollment.courseId._id
      : String(student.enrollment?.courseId || '');

  const currentFacultyId =
    typeof student.enrollment?.facultyId === 'object'
      ? student.enrollment.facultyId._id
      : String(student.enrollment?.facultyId || '');

  const availableCourses = courses.filter((c) => c.status === 'ACTIVE' && c._id !== currentCourseId);

  const [newCourseId, setNewCourseId] = useState('');
  const [preview, setPreview] = useState<CourseChangePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [selectedModuleIds, setSelectedModuleIds] = useState<string[]>([]);
  const [carryOverModuleIds, setCarryOverModuleIds] = useState<string[]>([]);
  const [facultyId, setFacultyId] = useState(currentFacultyId);
  const [courseFee, setCourseFee] = useState(student.fees?.courseFee || 0);
  const [courseDuration, setCourseDuration] = useState(student.enrollment?.courseDuration || '6 Months');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!newCourseId) {
      setPreview(null);
      setSelectedModuleIds([]);
      setCarryOverModuleIds([]);
      return;
    }

    setPreviewLoading(true);
    api
      .get(`/students/${student.studentId}/change-course-preview`, {
        params: { newCourseId },
      })
      .then((res) => {
        const data: CourseChangePreview = res.data.data;
        setPreview(data);
        setSelectedModuleIds(data.moduleAnalysis.map((m) => m.newModule._id));
        setCarryOverModuleIds(
          data.moduleAnalysis.filter((m) => m.hasExamRecord).map((m) => m.newModule._id)
        );
      })
      .catch((err) => {
        setPreview(null);
        toast.error(err.response?.data?.message || 'Failed to analyze target course');
      })
      .finally(() => setPreviewLoading(false));
  }, [newCourseId, student.studentId]);

  const toggleModule = (modId: string) => {
    setSelectedModuleIds((prev) =>
      prev.includes(modId) ? prev.filter((id) => id !== modId) : [...prev, modId]
    );
  };

  const toggleCarryOver = (modId: string) => {
    setCarryOverModuleIds((prev) =>
      prev.includes(modId) ? prev.filter((id) => id !== modId) : [...prev, modId]
    );
  };

  const handleSubmit = async () => {
    if (!newCourseId) {
      toast.error('Please select a new course');
      return;
    }
    if (selectedModuleIds.length === 0) {
      toast.error('Please select at least one module for the new course');
      return;
    }
    if (!reason.trim()) {
      toast.error('Please enter a reason for changing the course');
      return;
    }
    if (preview?.hasActiveAttempt) {
      toast.error('Student has an active exam in progress. Wait until it completes.');
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.post(`/students/${student.studentId}/change-course`, {
        newCourseId,
        moduleIds: selectedModuleIds,
        carryOverModuleIds,
        facultyId: facultyId || undefined,
        courseFee: Number(courseFee),
        courseDuration: courseDuration.trim() || undefined,
        reason: reason.trim(),
      });
      toast.success(data.message || 'Course changed successfully');
      onSuccess();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Failed to change student course');
    } finally {
      setSubmitting(false);
    }
  };

  const commonExamCount =
    preview?.moduleAnalysis.filter(
      (m) => m.hasExamRecord && selectedModuleIds.includes(m.newModule._id) && carryOverModuleIds.includes(m.newModule._id)
    ).length || 0;

  return (
    <Modal
      open={true}
      onClose={onClose}
      title={`Change Course — ${student.personalInfo?.name} (${student.studentId})`}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="gradient"
            onClick={handleSubmit}
            loading={submitting}
            disabled={!newCourseId || !reason.trim() || selectedModuleIds.length === 0 || Boolean(preview?.hasActiveAttempt)}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Confirm Course Change
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Current Course Banner */}
        <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Current Enrolled Course</p>
            <p className="text-sm font-bold text-white mt-0.5 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-indigo-400" />
              <span>{student.enrollment?.courseTitleSnapshot}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {student.enrollment?.moduleSnapshots?.map((m) => (
              <span
                key={String(m.moduleId)}
                className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-slate-300"
              >
                {m.title}
              </span>
            ))}
          </div>
        </div>

        {/* Select Target Course */}
        <Select
          label="Transfer To New Course *"
          value={newCourseId}
          onChange={(e) => setNewCourseId(e.target.value)}
          placeholder="Select target course..."
          options={availableCourses.map((c) => ({
            value: c._id,
            label: `${c.title} (${c.courseId}) — ${c.moduleIds?.length || 0} modules`,
          }))}
        />

        {/* Preview Loading */}
        {previewLoading && (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Spinner />
            <span>Analyzing common modules and existing exam marks...</span>
          </div>
        )}

        {/* Active Exam Warning */}
        {preview?.hasActiveAttempt && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
            <span>
              This student currently has an <strong>active in-progress exam</strong>. Wait for it to be submitted or expire before changing their course.
            </span>
          </div>
        )}

        {/* Module & Carry-Over Analysis */}
        {preview && !previewLoading && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-200 flex items-center justify-between">
              <span>
                Common module exams already given will have their marks carried over automatically.
              </span>
              <Badge variant="success">{commonExamCount} Carried Over</Badge>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                New Course Modules ({preview.moduleAnalysis.length})
              </p>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {preview.moduleAnalysis.map((item) => {
                  const isSelected = selectedModuleIds.includes(item.newModule._id);
                  const isCarryOver = carryOverModuleIds.includes(item.newModule._id);
                  const res = item.carriedOverResult;

                  return (
                    <div
                      key={item.newModule._id}
                      className={`p-3.5 rounded-xl border transition-all text-xs ${
                        !isSelected
                          ? 'bg-slate-950/40 border-white/5 opacity-55'
                          : item.hasExamRecord && isCarryOver
                          ? 'bg-emerald-950/20 border-emerald-500/30'
                          : 'bg-white/[0.03] border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleModule(item.newModule._id)}
                            className="mt-0.5 accent-indigo-500 rounded"
                          />
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-white">{item.newModule.title}</span>
                              <span className="font-mono text-[10px] text-slate-400">({item.newModule.moduleId})</span>
                              {item.hasExamRecord ? (
                                <Badge variant="success" dot>
                                  Common · Exam Completed
                                </Badge>
                              ) : item.matchType === 'COMMON_TITLE_NOT_ATTEMPTED' ? (
                                <Badge variant="info">Common · Not Attempted</Badge>
                              ) : (
                                <Badge variant="default">New Course Exam</Badge>
                              )}
                            </div>

                            {item.hasExamRecord && item.matchedOldModule && res && (
                              <div className="mt-1.5 space-y-1 text-[11px]">
                                <p className="text-emerald-300 flex items-center gap-1.5 flex-wrap">
                                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                                  <span>
                                    Matched "{item.matchedOldModule.title}" →{' '}
                                    <strong>{res.status}</strong>
                                    {res.totalMarks !== null && res.maximumMarks !== null
                                      ? ` (${res.totalMarks} / ${res.maximumMarks} marks)`
                                      : ' (Pending Practical Review)'}
                                  </span>
                                </p>
                                {isSelected && (
                                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={isCarryOver}
                                      onChange={() => toggleCarryOver(item.newModule._id)}
                                      className="accent-emerald-500"
                                    />
                                    <span>Carry over existing marks & exempt from retaking</span>
                                  </label>
                                )}
                              </div>
                            )}
                          </div>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {preview.droppedModules.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200 space-y-1">
                <p className="font-semibold text-amber-300">
                  Modules from previous course not in {preview.newCourse.title}:
                </p>
                <p className="text-amber-200/80">
                  {preview.droppedModules.map((d) => d.title).join(', ')} (Any prior exam history will be archived).
                </p>
              </div>
            )}

            {/* Faculty / Fee / Duration Updates */}
            <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-white/5">
              <Select
                label="Assigned Faculty"
                value={facultyId}
                onChange={(e) => setFacultyId(e.target.value)}
                options={faculties
                  .filter((f) => f.status === 'ACTIVE')
                  .map((f) => ({ value: f._id, label: f.name }))}
              />
              <Input
                label="Course Fee (₹)"
                type="number"
                value={courseFee}
                onChange={(e) => setCourseFee(Number(e.target.value))}
              />
              <Input
                label="Course Duration"
                value={courseDuration}
                onChange={(e) => setCourseDuration(e.target.value)}
              />
            </div>

            {/* Mandatory Reason */}
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1.5">
                Reason for Course Change <span className="text-rose-400">*</span>
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Student requested transfer from MERN Stack to Java Full Stack..."
                className="w-full bg-slate-950/70 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 resize-none h-20 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
