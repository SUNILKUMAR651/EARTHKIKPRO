import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Clock,
  Send,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { formatAnswerBadge, STUDIO_QUESTION_TYPE_LABELS } from '../../utils/studioCatalog.ts';
import type { StudioQuestionType } from '../../types/studio.ts';
import { MathText } from '../MathText.tsx';
import { ExplanationView } from '../ExplanationView.tsx';

interface PublicTestMeta {
  id: number;
  title: string;
  shareCode: string;
  durationMinutes: number;
  passingScorePercent: number;
  showResultImmediately: boolean;
  allowAnswerReview: boolean;
  instituteName: string;
  examName: string;
  boardOrClass: string;
  instructions: string[];
  sections: Array<{ id: string; title: string; instructions?: string }>;
  totalMarks: number;
  questionCount: number;
}

interface PublicTestQuestion {
  id: number;
  sectionId: string;
  questionNumber: string;
  questionType: StudioQuestionType;
  subject: string;
  marks: number;
  negativeMarks: number;
  passageText: string;
  questionText: string;
  options: Array<{ key: string; text: string }>;
}

interface SubmitResultPayload {
  attemptId: number;
  showResultImmediately: boolean;
  allowAnswerReview: boolean;
  summary: {
    scoreObtained: number;
    maxScore: number;
    percentage: number;
    correctCount: number;
    wrongCount: number;
    unattemptedCount: number;
    passed: boolean;
  } | null;
  review: Array<{
    questionId: number;
    questionNumber: string;
    questionText: string;
    options: Array<{ key: string; text: string }>;
    givenAnswer: string;
    correctAnswer: string;
    explanation: string;
    isCorrect: boolean;
    marksAwarded: number;
  }>;
}

interface OnlineTestPlayerProps {
  shareCode: string;
  onExit?: () => void;
  onAttemptSaved?: () => void;
}

export const OnlineTestPlayer: React.FC<OnlineTestPlayerProps> = ({
  shareCode,
  onExit,
  onAttemptSaved,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [testMeta, setTestMeta] = useState<PublicTestMeta | null>(null);
  const [questions, setQuestions] = useState<PublicTestQuestion[]>([]);

  const [stage, setStage] = useState<'intro' | 'running' | 'submitted'>('intro');
  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [studentRollNo, setStudentRollNo] = useState('');

  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [markedReview, setMarkedReview] = useState<Record<number, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmitResultPayload | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ test: PublicTestMeta; questions: PublicTestQuestion[] }>(
      `/api/public/tests/${encodeURIComponent(shareCode)}`,
    )
      .then((res) => {
        if (!active) return;
        setTestMeta(res.test);
        setQuestions(res.questions || []);
        setSecondsLeft((res.test.durationMinutes || 60) * 60);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load online test.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareCode]);

  const handleSubmitTest = useCallback(async () => {
    if (!testMeta || submitting || stage === 'submitted') return;
    setSubmitting(true);
    setError(null);
    try {
      const totalSeconds = (testMeta.durationMinutes || 60) * 60;
      const spent = Math.max(0, totalSeconds - secondsLeft);
      const res = await apiFetch<SubmitResultPayload>(
        `/api/public/tests/${encodeURIComponent(testMeta.shareCode)}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({
            studentName: studentName.trim() || 'Student',
            studentEmail: studentEmail.trim(),
            studentRollNo: studentRollNo.trim(),
            timeSpentSeconds: spent,
            answers,
          }),
        },
      );
      setResult(res);
      setStage('submitted');
      onAttemptSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  }, [
    answers,
    onAttemptSaved,
    secondsLeft,
    stage,
    studentEmail,
    studentName,
    studentRollNo,
    submitting,
    testMeta,
  ]);

  useEffect(() => {
    if (stage !== 'running') return;
    if (secondsLeft <= 0) {
      void handleSubmitTest();
      return;
    }
    const timer = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [stage, secondsLeft, handleSubmitTest]);

  const formatTimer = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-600 dark:text-slate-400">
        Loading online test ({shareCode})...
      </div>
    );
  }

  if (error && !testMeta) {
    return (
      <div className="max-w-xl mx-auto p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center gap-2 text-red-600 dark:text-red-400 text-sm font-semibold">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
        {onExit && (
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Studio</span>
          </button>
        )}
      </div>
    );
  }

  if (!testMeta) return null;

  // Stage 1: Candidate Registration & Instructions
  if (stage === 'intro') {
    return (
      <div className="max-w-2xl mx-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <div className="text-xs font-semibold text-[#0D9488] uppercase tracking-wider">
              {testMeta.instituteName} · {testMeta.examName}
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white mt-1">
              {testMeta.title}
            </h1>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {testMeta.questionCount} Questions · {testMeta.totalMarks} Marks · {testMeta.durationMinutes} Minutes · Passing {testMeta.passingScorePercent}%
            </div>
          </div>
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Back
            </button>
          )}
        </div>

        {testMeta.instructions.length > 0 && (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Examination Instructions
            </div>
            {testMeta.instructions.map((inst, i) => (
              <div key={i} className="text-xs text-slate-600 dark:text-slate-400">
                {i + 1} {inst}
              </div>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!studentName.trim()) {
              setError('Please enter your full name.');
              return;
            }
            setError(null);
            setStage('running');
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Student Name *
              </label>
              <input
                type="text"
                required
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="Enter full name"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Roll Number / ID (Optional)
              </label>
              <input
                type="text"
                value={studentRollNo}
                onChange={(e) => setStudentRollNo(e.target.value)}
                placeholder="e.g. ROLL-104"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Email Address (Optional)
            </label>
            <input
              type="email"
              value={studentEmail}
              onChange={(e) => setStudentEmail(e.target.value)}
              placeholder="student@example.com"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-semibold cursor-pointer"
          >
            Start Online Examination
          </button>
        </form>
      </div>
    );
  }

  // Stage 3: Submitted Scorecard & Solution Review
  if (stage === 'submitted' && result) {
    const s = result.summary;
    return (
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <div className="text-xs font-semibold text-[#0D9488]">
                Test Submitted · {studentName} {studentRollNo ? `(${studentRollNo})` : ''}
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                {testMeta.title}
              </h2>
            </div>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Studio</span>
              </button>
            )}
          </div>

          {s ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-4">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Score</div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {s.scoreObtained} / {s.maxScore}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Percentage</div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {s.percentage}%
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Status</div>
                <div
                  className={`text-lg font-bold mt-0.5 ${
                    s.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {s.passed ? 'Passed' : 'Not Passed'}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Correct / Wrong</div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {s.correctCount} / {s.wrongCount}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Unattempted</div>
                <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {s.unattemptedCount}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-sm text-slate-700 dark:text-slate-300">
              Your response has been recorded. Results will be released by your instructor.
            </div>
          )}
        </div>

        {result.review.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Detailed Answer & Solution Review
            </h3>
            {result.review.map((item, idx) => (
              <div
                key={item.questionId}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    Q{item.questionNumber || idx + 1}. <MathText text={item.questionText} />
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 tabular-nums ${
                      item.isCorrect
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {item.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                    <span>{item.marksAwarded >= 0 ? `+${item.marksAwarded}` : item.marksAwarded}</span>
                  </span>
                </div>

                {item.options && item.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {item.options.map((opt) => (
                      <div
                        key={opt.key}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40"
                      >
                        <span className="font-bold mr-1.5">({opt.key})</span>
                        <MathText text={opt.text} />
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span className="text-slate-600 dark:text-slate-400">
                    Your Answer:{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {item.givenAnswer ? formatAnswerBadge(item.givenAnswer) : 'Unattempted'}
                    </strong>
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                    Answer: {formatAnswerBadge(item.correctAnswer)}
                  </span>
                </div>

                {item.explanation && <ExplanationView text={item.explanation} label="Solution:" />}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Stage 2: Active CBT Runner
  const currentQ = questions[currentIdx];
  const currentVal = currentQ ? answers[String(currentQ.id)] || '' : '';
  const selectedMulti = new Set(
    currentVal
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
  );

  const toggleMultiOption = (key: string) => {
    if (!currentQ) return;
    const next = new Set(selectedMulti);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    const joined = Array.from(next).sort().join(',');
    setAnswers((prev) => ({ ...prev, [String(currentQ.id)]: joined }));
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4">
      {/* Top CBT Header */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">{testMeta.title}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {studentName} · Question {currentIdx + 1} of {questions.length}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm font-mono font-bold tabular-nums ${
              secondsLeft <= 120
                ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>{formatTimer(secondsLeft)}</span>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmitTest()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'Submitting...' : 'Submit Test'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Question Area */}
        {currentQ && (
          <div className="lg:col-span-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Q{currentQ.questionNumber || currentIdx + 1} · {currentQ.subject} ·{' '}
                {STUDIO_QUESTION_TYPE_LABELS[currentQ.questionType] || currentQ.questionType}
              </span>
              <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                +{currentQ.marks} / -{currentQ.negativeMarks} Marks
              </span>
            </div>

            {currentQ.passageText && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <div className="font-bold text-slate-900 dark:text-white mb-1">Passage / Case Study</div>
                <MathText text={currentQ.passageText} />
              </div>
            )}

            <div className="text-sm font-medium text-slate-900 dark:text-white leading-relaxed">
              <MathText text={currentQ.questionText} />
            </div>

            {currentQ.options && currentQ.options.length > 0 ? (
              <div className="space-y-2">
                {currentQ.questionType === 'multiple_mcq' && (
                  <div className="text-[11px] font-medium text-slate-500">
                    Multiple Correct: select all applicable options
                  </div>
                )}
                {currentQ.options.map((opt) => {
                  const isChecked =
                    currentQ.questionType === 'multiple_mcq'
                      ? selectedMulti.has(opt.key.toUpperCase())
                      : currentVal.toUpperCase() === opt.key.toUpperCase();

                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        if (currentQ.questionType === 'multiple_mcq') {
                          toggleMultiOption(opt.key.toUpperCase());
                        } else {
                          setAnswers((prev) => ({
                            ...prev,
                            [String(currentQ.id)]: opt.key.toUpperCase(),
                          }));
                        }
                      }}
                      className={`w-full text-left px-4 py-3 rounded-xl border text-sm flex items-start gap-3 transition-colors cursor-pointer ${
                        isChecked
                          ? 'border-[#0D9488] bg-teal-50/80 dark:bg-teal-950/40 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-md text-xs font-bold flex items-center justify-center shrink-0 ${
                          isChecked
                            ? 'bg-[#0D9488] text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {opt.key}
                      </span>
                      <span className="flex-1">
                        <MathText text={opt.text} />
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Your Answer ({STUDIO_QUESTION_TYPE_LABELS[currentQ.questionType] || 'Response'})
                </label>
                {currentQ.questionType === 'short_answer' ||
                currentQ.questionType === 'long_answer' ||
                currentQ.questionType === 'descriptive' ? (
                  <textarea
                    rows={5}
                    value={currentVal}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [String(currentQ.id)]: e.target.value }))
                    }
                    placeholder="Write your response..."
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                ) : (
                  <input
                    type="text"
                    value={currentVal}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [String(currentQ.id)]: e.target.value }))
                    }
                    placeholder={
                      currentQ.questionType === 'numerical'
                        ? 'Enter exact numerical value...'
                        : 'Enter your answer...'
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                )}
              </div>
            )}

            {/* Navigation Footer */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setMarkedReview((prev) => ({ ...prev, [currentQ.id]: !prev[currentQ.id] }))
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    markedReview[currentQ.id]
                      ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>{markedReview[currentQ.id] ? 'Marked for Review' : 'Mark for Review'}</span>
                </button>
                {currentVal && (
                  <button
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => {
                        const copy = { ...prev };
                        delete copy[String(currentQ.id)];
                        return copy;
                      })
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    Clear Response
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  disabled={currentIdx >= questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Question Palette */}
        <div className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4 h-fit">
          <div className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
            Question Palette
          </div>
          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const answered = Boolean(answers[String(q.id)]?.trim());
              const review = Boolean(markedReview[q.id]);
              const active = idx === currentIdx;

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`h-9 rounded-lg text-xs font-bold tabular-nums border cursor-pointer transition-colors ${
                    active
                      ? 'ring-2 ring-[#0D9488] border-[#0D9488]'
                      : 'border-slate-200 dark:border-slate-700'
                  } ${
                    review
                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                      : answered
                        ? 'bg-[#0D9488] text-white'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
            <div>Answered: {Object.values(answers).filter((v) => v.trim()).length} / {questions.length}</div>
            <div>Marked for Review: {Object.values(markedReview).filter(Boolean).length}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
