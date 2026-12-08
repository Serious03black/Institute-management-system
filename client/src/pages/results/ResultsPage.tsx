import React, { useState, useEffect, useCallback } from 'react';
import { Search, CheckCircle, XCircle, Clock, Code, Award, Check, Sparkles, RefreshCw, AlertCircle } from 'lucide-react';
import { PageHeader, Badge, Card, Spinner, ErrorMessage } from '../../components/ui/Cards';
import { Table, Pagination } from '../../components/ui/Table';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import api from '../../services/api';
import type { ExamAttempt, ModuleResult, Student, ReexamAuthorization, ReexamEligibleModule } from '../../types';
import toast from 'react-hot-toast';
import { format } from 'date-fns';

export function ResultsPage() {
  const [tab, setTab] = useState<'check' | 'all' | 'practical' | 'reexam'>('check');

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Results & Practical Evaluation"
        subtitle="Review practical programming submissions, examine academic transcripts, and authorize re-examinations"
      />

      {/* Tabs */}
      <div className="flex gap-1.5 p-1.5 rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-white/10 overflow-x-auto">
        {[
          { key: 'check', label: 'Lookup Student Transcript' },
          { key: 'all', label: 'All Exam Results' },
          { key: 'practical', label: 'Practical Evaluations Queue' },
          { key: 'reexam', label: 'Re-Exam Authorization' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key as typeof tab)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all duration-200 whitespace-nowrap cursor-pointer ${
              tab === t.key
                ? 'bg-gradient-to-r from-indigo-600 to-indigo-500 text-white shadow-lg shadow-indigo-600/30'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'check' && <CheckResultsTab />}
      {tab === 'all' && <AllResultsTab />}
      {tab === 'practical' && <PracticalEvalTab />}
      {tab === 'reexam' && <ReexamTab />}
    </div>
  );
}

function CheckResultsTab() {
  const [studentId, setStudentId] = useState('');
  const [results, setResults] = useState<{
    student: Student;
    results: ModuleResult[];
    allAttempts: ExamAttempt[];
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const searchResults = async () => {
    if (!studentId.trim()) return;
    setLoading(true);
    setResults(null);
    try {
      const { data } = await api.get(`/results/student/${studentId}`);
      setResults(data.data);
    } catch {
      toast.error('Student not found or no results recorded yet');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <Card className="p-6">
        <h3 className="text-base font-bold text-white font-heading mb-1">Student Transcript Lookup</h3>
        <p className="text-xs text-slate-400 mb-4">
          Enter a Student ID to view their modular marks, percentages, and pass/fail standing
        </p>
        <div className="flex gap-2.5">
          <div className="flex-1 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && searchResults()}
              placeholder="Enter Student ID (e.g. STU268932)..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-950/70 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <Button onClick={searchResults} loading={loading} variant="gradient">
            Search Transcript
          </Button>
        </div>
      </Card>

      {results && (
        <div className="space-y-4">
          <Card className="p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center text-white font-bold text-base shadow-md">
              {results.student.personalInfo?.name?.charAt(0) || 'S'}
            </div>
            <div>
              <h3 className="font-bold text-white text-base font-heading">
                {results.student.personalInfo?.name}
              </h3>
              <p className="font-mono text-indigo-400 text-xs mt-0.5">
                {results.student.studentId} · {results.student.enrollment?.courseTitleSnapshot}
              </p>
            </div>
          </Card>

          {results.results.filter((r) => !r.isArchivedFromCourseChange).length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs rounded-2xl bg-white/[0.02] border border-white/5">
              No finalized exam results recorded for this student yet.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {results.results
                .filter((r) => !r.isArchivedFromCourseChange)
                .map((result) => {
                  const mod = result.moduleId as { title: string; moduleId: string };
                  const pct = result.maximumMarks > 0 ? Math.round((result.totalMarks / result.maximumMarks) * 100) : 0;
                  const isPass = result.status === 'PASS';
                  return (
                    <Card key={result._id} className="p-5 flex flex-col justify-between">
                      <div>
                        <div className="flex justify-between items-start mb-3 gap-2">
                          <div>
                            <h4 className="font-bold text-white text-sm font-heading">{mod?.title || 'Module'}</h4>
                            <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                              <span className="font-mono text-[10px] text-slate-400">{mod?.moduleId}</span>
                              {result.carriedOverFromCourseTitle && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                                  Carried over from {result.carriedOverFromCourseTitle}
                                </span>
                              )}
                            </div>
                          </div>
                          <Badge variant={isPass ? 'success' : result.status === 'FAIL' ? 'danger' : 'warning'} dot>
                            {result.status}
                          </Badge>
                        </div>

                        <div className="space-y-2 text-xs bg-white/[0.02] p-3.5 rounded-xl border border-white/5">
                          <div className="flex justify-between">
                            <span className="text-slate-400">Objective Marks:</span>
                            <span className="font-semibold text-white">{result.objectiveMarks}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-400">Practical Evaluation:</span>
                            <span className="font-semibold text-white">{result.practicalMarks}</span>
                          </div>
                          <div className="flex justify-between border-t border-white/5 pt-2">
                            <span className="text-slate-300 font-semibold">Total Score:</span>
                            <span className={`font-extrabold text-sm ${isPass ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {result.totalMarks} / {result.maximumMarks}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-400">Passing Threshold:</span>
                            <span className="text-slate-400">{result.passingMarks}</span>
                          </div>
                        </div>
                      </div>

                      {/* Progress Gauge */}
                      <div className="mt-4 pt-3 border-t border-white/5">
                        <div className="flex justify-between text-[11px] mb-1.5">
                          <span className="text-slate-400">Percentage Attained</span>
                          <span className={`font-bold ${isPass ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {pct}%
                          </span>
                        </div>
                        <div className="h-2 bg-slate-950 rounded-full overflow-hidden p-0.5 border border-white/5">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isPass ? 'bg-gradient-to-r from-emerald-500 to-teal-400' : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(pct, 100)}%` }}
                          />
                        </div>
                      </div>
                    </Card>
                  );
                })}
            </div>
          )}

          {results.results.some((r) => r.isArchivedFromCourseChange) && (
            <div className="pt-3 border-t border-white/5 space-y-3">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Archived Results From Previous Course(s)
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                {results.results
                  .filter((r) => r.isArchivedFromCourseChange)
                  .map((result) => {
                    const mod = result.moduleId as { title: string; moduleId: string };
                    return (
                      <Card key={result._id} className="p-4 opacity-75 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-semibold text-slate-200">{mod?.title || 'Module'}</p>
                          <p className="text-[11px] text-slate-500 font-mono">{mod?.moduleId}</p>
                        </div>
                        <div className="text-right">
                          <Badge variant={result.status === 'PASS' ? 'success' : 'danger'}>{result.status}</Badge>
                          <p className="text-slate-300 font-mono mt-1">
                            {result.totalMarks} / {result.maximumMarks}
                          </p>
                        </div>
                      </Card>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AllResultsTab() {
  const [results, setResults] = useState<ModuleResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState('');

  const fetchResults = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/results', {
        params: { page, limit: 20, status: statusFilter || undefined },
      });
      setResults(data.data || []);
      setTotal(data.total || 0);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    fetchResults();
  }, [fetchResults]);

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (r: ModuleResult) => (
        <div>
          <p className="font-semibold text-white">{(r.studentId as Student)?.personalInfo?.name}</p>
          <p className="font-mono text-xs text-indigo-400">{(r.studentId as Student)?.studentId}</p>
        </div>
      ),
    },
    {
      key: 'module',
      header: 'Module Examined',
      render: (r: ModuleResult) => (
        <span className="text-slate-200 font-medium">{(r.moduleId as { title: string })?.title}</span>
      ),
    },
    {
      key: 'objective',
      header: 'Objective',
      render: (r: ModuleResult) => (
        <span className="text-xs font-mono text-slate-300">{r.objectiveMarks}</span>
      ),
    },
    {
      key: 'practical',
      header: 'Practical',
      render: (r: ModuleResult) => (
        <span className="text-xs font-mono text-slate-300">{r.practicalMarks}</span>
      ),
    },
    {
      key: 'total',
      header: 'Final Score',
      render: (r: ModuleResult) => {
        const isPass = r.totalMarks >= r.passingMarks;
        return (
          <span className={`font-mono font-bold ${isPass ? 'text-emerald-400' : 'text-rose-400'}`}>
            {r.totalMarks} / {r.maximumMarks}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Standing',
      render: (r: ModuleResult) => (
        <Badge
          variant={
            r.status === 'PASS'
              ? 'success'
              : r.status === 'FAIL'
              ? 'danger'
              : 'warning'
          }
          dot
        >
          {r.status}
        </Badge>
      ),
    },
    {
      key: 'date',
      header: 'Finalized',
      render: (r: ModuleResult) => (
        <span className="text-xs text-slate-400">
          {r.finalizedAt ? format(new Date(r.finalizedAt), 'dd MMM yyyy') : '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="max-w-xs">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full px-3.5 py-2 text-xs bg-slate-950/70 border border-white/10 text-white rounded-xl focus:outline-none focus:border-indigo-500"
          >
            <option value="" className="bg-slate-900">All Examination Statuses</option>
            <option value="PASS" className="bg-slate-900">Passed Students</option>
            <option value="FAIL" className="bg-slate-900">Failed / Re-Exam Required</option>
            <option value="PENDING_REVIEW" className="bg-slate-900">Pending Instructor Review</option>
          </select>
        </div>
      </Card>

      <Table
        columns={columns}
        data={results}
        loading={loading}
        rowKey={(r) => r._id}
        emptyMessage="No examination results recorded"
      />
      <Pagination page={page} total={total} limit={20} onPage={setPage} />
    </div>
  );
}

function PracticalEvalTab() {
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [evalTarget, setEvalTarget] = useState<ExamAttempt | null>(null);
  const [marks, setMarks] = useState<
    { questionId: string; awardedMarks: number; isCorrect: boolean; comment: string }[]
  >([]);
  const [evalLoading, setEvalLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/results/pending-practical', { params: { page, limit: 20 } });
      setAttempts(data.data || []);
      setTotal(data.total || 0);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const openEval = (attempt: ExamAttempt) => {
    const practicalQs = attempt.selectedQuestions?.filter((q) => q.section === 'PRACTICAL') || [];
    setMarks(
      practicalQs.map((q) => ({
        questionId: q.questionId,
        awardedMarks: 5,
        isCorrect: true,
        comment: '',
      }))
    );
    setEvalTarget(attempt);
  };

  const submitEvaluation = async () => {
    if (!evalTarget) return;
    setEvalLoading(true);
    try {
      await api.post(`/results/${evalTarget.attemptId}/practical-evaluation`, {
        questionEvaluations: marks,
      });
      toast.success('Practical code evaluation submitted & finalized!');
      setEvalTarget(null);
      fetchData();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Failed to submit evaluation');
    } finally {
      setEvalLoading(false);
    }
  };

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (a: ExamAttempt) => (
        <div>
          <p className="font-semibold text-white">{(a.studentId as Student)?.personalInfo?.name}</p>
          <p className="font-mono text-xs text-indigo-400">{(a.studentId as Student)?.studentId}</p>
        </div>
      ),
    },
    {
      key: 'module',
      header: 'Module',
      render: (a: ExamAttempt) => (
        <span className="text-slate-200">{(a.moduleId as { title: string })?.title}</span>
      ),
    },
    {
      key: 'submitted',
      header: 'Submitted',
      render: (a: ExamAttempt) => (
        <span className="text-xs text-slate-400">
          {a.submissionTime ? format(new Date(a.submissionTime), 'dd MMM, HH:mm') : '—'}
        </span>
      ),
    },
    {
      key: 'obj',
      header: 'Objective Score',
      render: (a: ExamAttempt) => (
        <span className="font-mono text-emerald-400 font-semibold">
          {a.objectiveEvaluation?.totalObjectiveMarks ?? '—'}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (a: ExamAttempt) => (
        <Button
          size="sm"
          variant="gradient"
          icon={<Code className="w-3.5 h-3.5" />}
          onClick={() => openEval(a)}
        >
          Evaluate Code
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center gap-3">
        <Clock className="w-5 h-5 flex-shrink-0" />
        <span>
          Pending Evaluation Queue: Students listed below have submitted their examination, but their practical code submissions await instructor review.
        </span>
      </div>

      <Table
        columns={columns}
        data={attempts}
        loading={loading}
        rowKey={(a) => a._id}
        emptyMessage="No practical code submissions awaiting evaluation"
      />
      <Pagination page={page} total={total} limit={20} onPage={setPage} />

      {/* Practical Code Evaluation Modal */}
      <Modal
        open={!!evalTarget}
        onClose={() => setEvalTarget(null)}
        title={`Practical Code Evaluation — ${evalTarget?.attemptId}`}
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setEvalTarget(null)}>
              Cancel
            </Button>
            <Button variant="gradient" onClick={submitEvaluation} loading={evalLoading}>
              Submit Evaluation & Finalize
            </Button>
          </>
        }
      >
        {evalTarget && (
          <div className="space-y-6">
            {evalTarget.selectedQuestions
              ?.filter((q) => q.section === 'PRACTICAL')
              .map((q, idx) => {
                const ans = evalTarget.answers?.find((a) => a.questionId === q.questionId);
                const markEntry = marks[idx];
                return (
                  <div
                    key={q.questionId}
                    className="p-5 rounded-2xl bg-slate-950/60 border border-white/10 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center text-xs font-bold font-mono">
                          {idx + 1}
                        </span>
                        <h4 className="font-bold text-white text-xs font-heading">
                          Practical Programming Problem
                        </h4>
                      </div>
                      <Badge variant="purple">10 MARKS</Badge>
                    </div>

                    <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/5 text-xs text-slate-200 leading-relaxed">
                      {q.questionText}
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                        <Code className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Submitted Code Solution:</span>
                      </p>
                      <pre className="p-4 rounded-xl bg-[#030712] border border-white/10 text-emerald-400 font-mono text-xs overflow-x-auto whitespace-pre-wrap leading-relaxed shadow-inner">
                        {ans?.codeAnswer || '// Student submitted no practical code for this question.'}
                      </pre>
                    </div>

                    {markEntry && (
                      <div className="grid sm:grid-cols-3 gap-4 pt-3 border-t border-white/5 items-center">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                            Solution Verified?
                          </label>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setMarks((ms) =>
                                  ms.map((m, i) => (i === idx ? { ...m, isCorrect: true, awardedMarks: 5 } : m))
                                )
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                                markEntry.isCorrect
                                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                                  : 'bg-white/5 text-slate-400 border-white/10'
                              }`}
                            >
                              ✓ Correct
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMarks((ms) =>
                                  ms.map((m, i) => (i === idx ? { ...m, isCorrect: false, awardedMarks: 0 } : m))
                                )
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                                !markEntry.isCorrect
                                  ? 'bg-rose-500/20 text-rose-400 border-rose-500/40'
                                  : 'bg-white/5 text-slate-400 border-white/10'
                              }`}
                            >
                              ✕ Incorrect
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                            Marks Awarded (Max 10)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={markEntry.awardedMarks}
                            onChange={(e) =>
                              setMarks((ms) =>
                                ms.map((m, i) =>
                                  i === idx ? { ...m, awardedMarks: Number(e.target.value) } : m
                                )
                              )
                            }
                            className="w-24 bg-slate-950 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                            Instructor Remarks
                          </label>
                          <input
                            type="text"
                            value={markEntry.comment}
                            onChange={(e) =>
                              setMarks((ms) =>
                                ms.map((m, i) => (i === idx ? { ...m, comment: e.target.value } : m))
                              )
                            }
                            placeholder="Optional evaluation comments..."
                            className="w-full bg-slate-950 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </Modal>
    </div>
  );
}

function ReexamTab() {
  const [query, setQuery] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [modules, setModules] = useState<ReexamEligibleModule[]>([]);
  const [matchingStudents, setMatchingStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(false);

  // Modal state for re-assigning exam with mandatory reason
  const [modalMod, setModalMod] = useState<ReexamEligibleModule | null>(null);
  const [reason, setReason] = useState('');
  const [authorizeLoading, setAuthorizeLoading] = useState(false);

  // Re-exam authorization history
  const [history, setHistory] = useState<ReexamAuthorization[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [revokingId, setRevokingId] = useState('');

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const { data } = await api.get('/results/reexams', { params: { page: 1, limit: 15 } });
      setHistory(data.data || []);
    } catch {
      /* ignore */
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const loadStudentModules = async (targetStudentId: string) => {
    setLoading(true);
    setSelectedStudent(null);
    setModules([]);
    setMatchingStudents([]);
    try {
      const { data } = await api.get('/results/reexams/eligible', {
        params: { studentId: targetStudentId.trim() },
      });
      setSelectedStudent(data.data.student);
      setModules(data.data.modules || []);
    } catch {
      // Fallback: search students by name or partial ID
      try {
        const { data: studentRes } = await api.get('/students', {
          params: { search: targetStudentId.trim(), limit: 10 },
        });
        const list: Student[] = studentRes.data || [];
        if (list.length === 1) {
          const { data } = await api.get('/results/reexams/eligible', {
            params: { studentId: list[0].studentId },
          });
          setSelectedStudent(data.data.student);
          setModules(data.data.modules || []);
        } else if (list.length > 1) {
          setMatchingStudents(list);
        } else {
          toast.error('No student found matching that ID or name');
        }
      } catch {
        toast.error('Failed to search student exam records');
      }
    } finally {
      setLoading(false);
    }
  };

  const search = () => {
    if (!query.trim()) return;
    loadStudentModules(query);
  };

  const openReassignModal = (mod: ReexamEligibleModule) => {
    setModalMod(mod);
    setReason('');
  };

  const confirmAuthorize = async () => {
    if (!selectedStudent || !modalMod) return;
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      toast.error('Please enter a reason for re-assigning the exam');
      return;
    }
    setAuthorizeLoading(true);
    try {
      await api.post('/results/reexams', {
        studentId: selectedStudent.studentId,
        moduleId: modalMod.module.moduleId,
        reason: trimmedReason,
      });
      toast.success(`Re-exam assigned for ${modalMod.module.title}`);
      setModalMod(null);
      setReason('');
      await Promise.all([loadStudentModules(selectedStudent.studentId), fetchHistory()]);
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Failed to authorize re-exam');
    } finally {
      setAuthorizeLoading(false);
    }
  };

  const revokeAuthorization = async (authId: string) => {
    setRevokingId(authId);
    try {
      await api.delete(`/results/reexams/${authId}`);
      toast.success('Re-exam authorization revoked');
      if (selectedStudent) {
        await loadStudentModules(selectedStudent.studentId);
      }
      await fetchHistory();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || 'Failed to revoke authorization');
    } finally {
      setRevokingId('');
    }
  };

  const presetReasons = [
    'Technical / network interruption during exam',
    'Score improvement request',
    'Medical or personal emergency',
    'Re-evaluation requested by faculty',
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <Card className="p-6">
        <h3 className="text-base font-bold text-white font-heading mb-1">Re-Assign Exam / Re-Exam Authorization</h3>
        <p className="text-xs text-slate-400 mb-4">
          Search any student by ID or name to re-assign a completed module exam (whether passed, failed, or pending review) with a mandatory reason.
        </p>
        <div className="flex gap-2.5">
          <div className="flex-1 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && search()}
              placeholder="Enter Student ID or Name (e.g. STU268932)..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-950/70 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <Button onClick={search} loading={loading} variant="gradient">
            Search Student
          </Button>
        </div>

        {/* Multiple student matches picker */}
        {matchingStudents.length > 0 && (
          <div className="mt-4 pt-4 border-t border-white/5 space-y-2">
            <p className="text-xs text-slate-400">Multiple students found — select one:</p>
            <div className="grid sm:grid-cols-2 gap-2">
              {matchingStudents.map((st) => (
                <button
                  key={st._id}
                  onClick={() => {
                    setQuery(st.studentId);
                    loadStudentModules(st.studentId);
                  }}
                  className="text-left p-3 rounded-xl bg-white/[0.03] hover:bg-indigo-500/10 border border-white/10 hover:border-indigo-500/40 transition-all cursor-pointer"
                >
                  <p className="text-xs font-bold text-white">{st.personalInfo?.name}</p>
                  <p className="text-[11px] font-mono text-indigo-400">{st.studentId}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Selected Student Modules */}
      {selectedStudent && (
        <div className="space-y-4">
          <Card className="p-5 flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center text-white font-bold text-sm shadow-md">
                {selectedStudent.personalInfo?.name?.charAt(0) || 'S'}
              </div>
              <div>
                <h4 className="font-bold text-white text-sm font-heading">{selectedStudent.personalInfo?.name}</h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  <span className="font-mono text-indigo-400">{selectedStudent.studentId}</span>
                  {' · '}
                  {selectedStudent.enrollment?.courseTitleSnapshot}
                </p>
              </div>
            </div>
            <Badge variant={selectedStudent.status === 'CURRENT' ? 'success' : selectedStudent.status === 'CANCELLED' ? 'danger' : 'info'} dot>
              {selectedStudent.status}
            </Badge>
          </Card>

          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Enrolled Course Modules ({modules.length})
            </p>
            {modules.length === 0 ? (
              <Card className="p-6 text-center text-xs text-slate-400">
                No modules are enrolled for this student.
              </Card>
            ) : (
              modules.map((item) => {
                const statusBadge =
                  item.pendingAuthorization
                    ? { variant: 'info' as const, label: 'RE-EXAM PENDING' }
                    : item.hasActiveAttempt
                    ? { variant: 'warning' as const, label: 'IN PROGRESS' }
                    : item.resultStatus === 'PASS'
                    ? { variant: 'success' as const, label: 'PASS' }
                    : item.resultStatus === 'FAIL'
                    ? { variant: 'danger' as const, label: 'FAIL' }
                    : item.resultStatus === 'PENDING_REVIEW'
                    ? { variant: 'warning' as const, label: 'PENDING REVIEW' }
                    : { variant: 'default' as const, label: 'NOT ATTEMPTED' };

                return (
                  <Card key={item.module._id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-white text-sm font-heading">{item.module.title}</h4>
                        <span className="font-mono text-[10px] text-slate-400">({item.module.moduleId})</span>
                        <Badge variant={statusBadge.variant} dot>
                          {statusBadge.label}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                        {item.totalMarks !== null && item.maximumMarks !== null ? (
                          <span>
                            Score:{' '}
                            <strong className={item.resultStatus === 'PASS' ? 'text-emerald-400' : 'text-rose-400'}>
                              {item.totalMarks} / {item.maximumMarks}
                            </strong>{' '}
                            (Passing: {item.passingMarks})
                          </span>
                        ) : (
                          <span>Attempts taken: {item.attemptCount}</span>
                        )}
                        {item.lastAttemptType && (
                          <span className="text-[11px] text-slate-500">
                            Last attempt: {item.lastAttemptType} ({item.lastAttemptStatus?.replace(/_/g, ' ')})
                          </span>
                        )}
                      </div>

                      {item.pendingAuthorization && (
                        <div className="mt-1.5 px-3 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-xs text-indigo-200">
                          <span className="font-semibold text-indigo-300">Authorized Reason:</span>{' '}
                          {item.pendingAuthorization.reason}
                        </div>
                      )}

                      {!item.canAuthorize && !item.pendingAuthorization && item.ineligibleReason && (
                        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 text-slate-500" />
                          <span>{item.ineligibleReason}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      {item.pendingAuthorization ? (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => revokeAuthorization(item.pendingAuthorization!._id)}
                          loading={revokingId === item.pendingAuthorization._id}
                        >
                          Revoke
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="gradient"
                          disabled={!item.canAuthorize}
                          onClick={() => openReassignModal(item)}
                          icon={<RefreshCw className="w-3.5 h-3.5" />}
                        >
                          Re-Assign Exam
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Authorization History */}
      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-bold text-white font-heading">Recent Re-Exam Authorizations</h4>
            <p className="text-xs text-slate-400">Audit log of re-assigned exams and their reasons</p>
          </div>
          <Button size="sm" variant="secondary" onClick={fetchHistory} loading={historyLoading}>
            Refresh
          </Button>
        </div>

        {history.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500">
            No re-exam authorizations recorded yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {history.map((h) => {
              const st = h.studentId as Student;
              const mod = h.moduleId as { title: string; moduleId: string };
              return (
                <div
                  key={h._id}
                  className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-white">{st?.personalInfo?.name || 'Student'}</span>
                      <span className="font-mono text-indigo-400 text-[11px]">{st?.studentId}</span>
                      <span className="text-slate-500">→</span>
                      <span className="text-slate-200 font-medium">{mod?.title}</span>
                      <Badge
                        variant={
                          h.status === 'PENDING' ? 'info' : h.status === 'CONSUMED' ? 'success' : 'default'
                        }
                      >
                        {h.status}
                      </Badge>
                    </div>
                    <p className="text-slate-300">
                      <span className="text-slate-500">Reason:</span> {h.reason}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Prior Standing: {h.previousResultStatus}
                      {typeof h.previousScore === 'number' && typeof h.previousMaxMarks === 'number'
                        ? ` (${h.previousScore}/${h.previousMaxMarks})`
                        : ''}
                      {' · '}
                      By {h.authorizedBy} on {format(new Date(h.authorizedAt), 'dd MMM yyyy, HH:mm')}
                    </p>
                  </div>
                  {h.status === 'PENDING' && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => revokeAuthorization(h._id)}
                      loading={revokingId === h._id}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Re-Assign Exam Reason Modal */}
      <Modal
        open={!!modalMod}
        onClose={() => setModalMod(null)}
        title={`Re-Assign Exam — ${modalMod?.module.title || ''}`}
      >
        {modalMod && selectedStudent && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 text-xs space-y-1">
              <p className="text-slate-300">
                Student: <strong className="text-white">{selectedStudent.personalInfo?.name}</strong>{' '}
                <span className="font-mono text-indigo-400">({selectedStudent.studentId})</span>
              </p>
              <p className="text-slate-400">
                Current Standing:{' '}
                <strong
                  className={
                    modalMod.resultStatus === 'PASS'
                      ? 'text-emerald-400'
                      : modalMod.resultStatus === 'FAIL'
                      ? 'text-rose-400'
                      : 'text-amber-400'
                  }
                >
                  {modalMod.resultStatus}
                </strong>
                {modalMod.totalMarks !== null && modalMod.maximumMarks !== null
                  ? ` (${modalMod.totalMarks} / ${modalMod.maximumMarks})`
                  : ''}
              </p>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 mb-1.5 block">
                Reason for Re-Assigning Exam <span className="text-rose-400">*</span>
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Enter the reason for allowing this student to retake the exam..."
                className="w-full px-3.5 py-2.5 bg-slate-950/80 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                autoFocus
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {presetReasons.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReason(preset)}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-indigo-500/15 border border-white/10 hover:border-indigo-500/30 text-[11px] text-slate-300 transition-colors cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-white/5">
              <Button variant="secondary" onClick={() => setModalMod(null)}>
                Cancel
              </Button>
              <Button
                variant="gradient"
                onClick={confirmAuthorize}
                loading={authorizeLoading}
                disabled={!reason.trim()}
                icon={<RefreshCw className="w-3.5 h-3.5" />}
              >
                Authorize Re-Exam
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
