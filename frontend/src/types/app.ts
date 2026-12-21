export type PageId =
  | 'overview'
  | 'new-batch'
  | 'pyq-solver'
  | 'question-paper-studio'
  | 'mcq-generator'
  | 'batches'
  | 'batch-monitor'
  | 'pdf-extraction'
  | 'question-bank'
  | 'review-center'
  | 'prompt-library'
  | 'export-templates'
  | 'ai-models'
  | 'team'
  | 'api-management'
  | 'analytics'
  | 'audit-logs'
  | 'system-health'
  | 'settings'
  | 'help';

export interface Organization {
  id: number;
  name: string;
  slug: string;
  tagline: string;
  logoUrl?: string | null;
  primaryColor: string;
  watermarkText: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  displayName: string;
  avatarUrl?: string | null;
  role: 'super_admin' | 'admin' | 'manager' | 'reviewer' | 'member';
  organizationId: number;
  status: 'active' | 'suspended' | 'invited';
  mustChangePassword: boolean;
  emailVerified: boolean;
  sessionVersion: number;
  preferencesJson: {
    language?: string;
    defaultSubject?: string;
    defaultSolutionLength?: string;
    defaultAiModel?: string;
    defaultExportFormat?: string;
    theme?: 'light' | 'dark';
  };
  notificationPrefsJson: {
    batchCompletion?: boolean;
    batchFailure?: boolean;
    usageLimitWarning?: boolean;
    teamInvitations?: boolean;
    apiBudgetAlerts?: boolean;
  };
}

export interface UserLimits {
  dailyQuestionLimit: number;
  monthlyQuestionLimit: number;
  apiRequestLimit: number;
  tokenUsageLimit: number;
  maxBatchSize: number;
  pdfUploadLimitMb: number;
  monthlyApiBudgetUsd: number;
}

export interface BatchRecord {
  id: number;
  organizationId: number;
  createdBy: number | null;
  createdByName?: string;
  assignedTo: number | null;
  title: string;
  subject: string;
  solutionLength: string;
  outputLanguage: string;
  answerFormat: string;
  optionFormat: string;
  numberingStyle: string;
  mathNotation: string;
  difficultyTarget: string;
  sourceCitationRequired: boolean;
  aiProvider: string;
  aiModel: string;
  promptTemplateId: number | null;
  promptVersion: number | null;
  status: string;
  isArchived: boolean;
  totalQuestions: number;
  completedQuestions: number;
  failedQuestions: number;
  reviewQuestions: number;
  retryCount: number;
  estimatedCostUsd: number;
  avgProcessingMs: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionRecord {
  id: number;
  batchId: number;
  batchTitle?: string;
  originalNumber: string;
  sequenceIndex: number;
  originalText: string;
  formattedText: string | null;
  originalOptionsJson: Array<{ key: string; text: string }>;
  formattedOptionsJson: Array<{ key: string; text: string }>;
  detectedLanguage: string;
  detectedSubject: string;
  topic: string;
  difficulty: string;
  sourcePage: number | null;
  validationWarningsJson: string[];
  processingStatus: string;
  reviewStatus: string;
  correctOption: string | null;
  correctAnswerText: string | null;
  explanation: string | null;
  sourceReferencesJson: string[];
  reviewerComment: string | null;
  retryAttempts: number;
  lastError: string | null;
  processingTimeMs: number;
  tokenCount: number;
  contentHash: string;
  duplicateCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PromptTemplateRecord {
  id: number;
  name: string;
  category: string;
  description: string;
  content: string;
  isDefault: boolean;
  isShared: boolean;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExportTemplateRecord {
  id: number;
  name: string;
  format: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'json' | 'txt' | 'md' | 'html';
  isDefault: boolean;
  configJson: {
    includeAnswers: boolean;
    includeExplanations: boolean;
    separateAnswerKey: boolean;
    bilingualLayout: boolean;
    numberingMode: 'original' | 'sequential';
    headerText: string;
    footerText: string;
    watermarkText: string;
    showPageNumbers: boolean;
    fontFamily: string;
  };
}

export interface AIProviderRecord {
  id: number;
  slug: string;
  displayName: string;
  enabled: boolean;
  priority: number;
  defaultModel: string;
  mathModel: string;
  ocrModel: string;
  fallbackProvider: string | null;
  timeoutMs: number;
  maxConcurrency: number;
  monthlyBudgetUsd: number;
  envKeyName: string;
  keyConfigured: boolean;
  maskedKey: string;
  lastHealthStatus: string;
  lastHealthCheckedAt: string | null;
  lastError: string | null;
  usage: {
    requests: number;
    tokens: number;
    costUsd: number;
  };
}

export interface AIModelRecord {
  id: number;
  providerSlug: string;
  modelId: string;
  displayName: string;
  category: string;
  contextWindow: number;
  inputCostPer1k: number;
  outputCostPer1k: number;
  enabled: boolean;
}

export interface AnalyticsResponse {
  kpis: {
    totalQuestions: number;
    completedQuestions: number;
    failedQuestions: number;
    awaitingReview: number;
    totalBatches: number;
    activeBatches: number;
    totalApiRequests: number;
    totalTokens: number;
    estimatedApiCost: number;
    avgProcessingMs: number;
    successRate: number;
    activeTeamMembers: number;
  };
  timeline: Array<{
    date: string;
    completed: number;
    failed: number;
    total: number;
    costUsd: number;
    avgMs: number;
  }>;
  providerUsage: Array<{
    provider: string;
    requests: number;
    tokens: number;
    costUsd: number;
  }>;
  teamProductivity: Array<{
    name: string;
    role: string;
    batches: number;
    questions: number;
  }>;
  recentBatches: BatchRecord[];
}
