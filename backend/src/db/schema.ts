import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().default('Earthpuls'),
  slug: text('slug').notNull().unique(),
  tagline: text('tagline').notNull().default('AI MCQ Processing & Exam Publishing Platform'),
  logoUrl: text('logo_url'),
  primaryColor: text('primary_color').notNull().default('#0D9488'),
  watermarkText: text('watermark_text').notNull().default('Earthpuls'),
  settingsJson: jsonb('settings_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    passwordHash: text('password_hash'),
    role: text('role').notNull().default('member'), // super_admin | admin | manager | member | reviewer
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('active'), // active | suspended | invited
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    emailVerified: boolean('email_verified').notNull().default(true),
    sessionVersion: integer('session_version').notNull().default(1),
    preferencesJson: jsonb('preferences_json')
      .$type<{
        language?: string;
        defaultSubject?: string;
        defaultSolutionLength?: string;
        defaultAiModel?: string;
        defaultExportFormat?: string;
        theme?: 'light' | 'dark';
      }>()
      .notNull()
      .default({}),
    notificationPrefsJson: jsonb('notification_prefs_json')
      .$type<{
        batchCompletion?: boolean;
        batchFailure?: boolean;
        usageLimitWarning?: boolean;
        teamInvitations?: boolean;
        apiBudgetAlerts?: boolean;
      }>()
      .notNull()
      .default({
        batchCompletion: true,
        batchFailure: true,
        usageLimitWarning: true,
        teamInvitations: true,
        apiBudgetAlerts: true,
      }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('profiles_org_idx').on(table.organizationId),
    index('profiles_role_idx').on(table.role),
  ],
);

export const invitations = pgTable(
  'invitations',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    role: text('role').notNull().default('member'),
    token: text('token').notNull().unique(),
    invitedBy: integer('invited_by').references(() => profiles.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('pending'), // pending | accepted | revoked | expired
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('invitations_org_email_idx').on(table.organizationId, table.email)],
);

export const passwordResets = pgTable('password_resets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userLimits = pgTable('user_limits', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => profiles.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  dailyQuestionLimit: integer('daily_question_limit').notNull().default(500),
  monthlyQuestionLimit: integer('monthly_question_limit').notNull().default(10000),
  apiRequestLimit: integer('api_request_limit').notNull().default(5000),
  tokenUsageLimit: integer('token_usage_limit').notNull().default(5000000),
  maxBatchSize: integer('max_batch_size').notNull().default(1000),
  pdfUploadLimitMb: integer('pdf_upload_limit_mb').notNull().default(25),
  monthlyApiBudgetUsd: doublePrecision('monthly_api_budget_usd').notNull().default(100),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const apiProviders = pgTable(
  'api_providers',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    slug: text('slug').notNull(), // gemini | openai | deepseek | anthropic | openrouter
    displayName: text('display_name').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    priority: integer('priority').notNull().default(1),
    defaultModel: text('default_model').notNull(),
    mathModel: text('math_model').notNull(),
    ocrModel: text('ocr_model').notNull(),
    fallbackProvider: text('fallback_provider'),
    timeoutMs: integer('timeout_ms').notNull().default(30000),
    maxConcurrency: integer('max_concurrency').notNull().default(3),
    monthlyBudgetUsd: doublePrecision('monthly_budget_usd').notNull().default(200),
    envKeyName: text('env_key_name').notNull(),
    lastHealthStatus: text('last_health_status').notNull().default('unknown'), // healthy | degraded | unconfigured | error | unknown
    lastHealthCheckedAt: timestamp('last_health_checked_at'),
    lastError: text('last_error'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('api_providers_org_slug_idx').on(table.organizationId, table.slug)],
);

export const aiModels = pgTable(
  'ai_models',
  {
    id: serial('id').primaryKey(),
    providerSlug: text('provider_slug').notNull(),
    modelId: text('model_id').notNull(),
    displayName: text('display_name').notNull(),
    category: text('category').notNull().default('general'), // general | math | ocr | fast
    contextWindow: integer('context_window').notNull().default(128000),
    inputCostPer1k: doublePrecision('input_cost_per_1k').notNull().default(0.00015),
    outputCostPer1k: doublePrecision('output_cost_per_1k').notNull().default(0.0006),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('ai_models_provider_model_idx').on(table.providerSlug, table.modelId)],
);

export const promptTemplates = pgTable(
  'prompt_templates',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    category: text('category').notNull().default('General'),
    description: text('description').notNull().default(''),
    content: text('content').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    isShared: boolean('is_shared').notNull().default(true),
    currentVersion: integer('current_version').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('prompt_templates_org_idx').on(table.organizationId)],
);

export const promptVersions = pgTable(
  'prompt_versions',
  {
    id: serial('id').primaryKey(),
    promptId: integer('prompt_id')
      .references(() => promptTemplates.id, { onDelete: 'cascade' })
      .notNull(),
    versionNumber: integer('version_number').notNull(),
    content: text('content').notNull(),
    changeNote: text('change_note').notNull().default('Initial version'),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('prompt_versions_prompt_idx').on(table.promptId)],
);

export const uploadedDocuments = pgTable(
  'uploaded_documents',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    uploadedBy: integer('uploaded_by').references(() => profiles.id, { onDelete: 'set null' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    pageCount: integer('page_count').notNull().default(1),
    extractionMode: text('extraction_mode').notNull().default('auto'), // auto | text | vision_ocr
    status: text('status').notNull().default('completed'), // pending | extracting | completed | failed
    rawText: text('raw_text').notNull().default(''),
    extractedPagesJson: jsonb('extracted_pages_json')
      .$type<
        Array<{
          pageNumber: number;
          text: string;
          method: 'embedded_text' | 'ai_vision_ocr';
          confidence: number;
          warnings: string[];
        }>
      >()
      .notNull()
      .default([]),
    lowConfidenceCount: integer('low_confidence_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('uploaded_documents_org_idx').on(table.organizationId)],
);

export const batches = pgTable(
  'batches',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    assignedTo: integer('assigned_to').references(() => profiles.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    subject: text('subject').notNull().default('General Knowledge'),
    solutionLength: text('solution_length').notNull().default('Normal Explanation'),
    outputLanguage: text('output_language').notNull().default('Same as original question'),
    answerFormat: text('answer_format').notNull().default('(A) Option Text'),
    optionFormat: text('option_format').notNull().default('(A) (B) (C) (D)'),
    numberingStyle: text('numbering_style').notNull().default('preserve'),
    mathNotation: text('math_notation').notNull().default('latex'),
    difficultyTarget: text('difficulty_target').notNull().default('auto'),
    sourceCitationRequired: boolean('source_citation_required').notNull().default(false),
    aiProvider: text('ai_provider').notNull().default('gemini'),
    aiModel: text('ai_model').notNull().default('gemini-4-hydrogen'),
    promptTemplateId: integer('prompt_template_id').references(() => promptTemplates.id, {
      onDelete: 'set null',
    }),
    promptVersion: integer('prompt_version'),
    status: text('status').notNull().default('pending'), // pending | queued | processing | paused | completed | partial | failed | cancelled
    isArchived: boolean('is_archived').notNull().default(false),
    totalQuestions: integer('total_questions').notNull().default(0),
    completedQuestions: integer('completed_questions').notNull().default(0),
    failedQuestions: integer('failed_questions').notNull().default(0),
    reviewQuestions: integer('review_questions').notNull().default(0),
    retryCount: integer('retry_count').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
    avgProcessingMs: integer('avg_processing_ms').notNull().default(0),
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('batches_org_status_idx').on(table.organizationId, table.status),
    index('batches_created_idx').on(table.createdAt),
  ],
);

export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    batchId: integer('batch_id')
      .references(() => batches.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    originalNumber: text('original_number').notNull(),
    sequenceIndex: integer('sequence_index').notNull(),
    originalText: text('original_text').notNull(),
    formattedText: text('formatted_text'),
    originalOptionsJson: jsonb('original_options_json')
      .$type<Array<{ key: string; text: string }>>()
      .notNull()
      .default([]),
    formattedOptionsJson: jsonb('formatted_options_json')
      .$type<Array<{ key: string; text: string }>>()
      .notNull()
      .default([]),
    detectedLanguage: text('detected_language').notNull().default('English'),
    detectedSubject: text('detected_subject').notNull().default('General Knowledge'),
    topic: text('topic').notNull().default('General'),
    difficulty: text('difficulty').notNull().default('Medium'),
    sourcePage: integer('source_page'),
    validationWarningsJson: jsonb('validation_warnings_json').$type<string[]>().notNull().default([]),
    processingStatus: text('processing_status').notNull().default('pending'), // pending | queued | processing | retrying | completed | failed | needs_review | cancelled
    reviewStatus: text('review_status').notNull().default('pending'), // pending | approved | rejected | needs_review
    correctOption: text('correct_option'),
    correctAnswerText: text('correct_answer_text'),
    explanation: text('explanation'),
    sourceReferencesJson: jsonb('source_references_json').$type<string[]>().notNull().default([]),
    reviewerComment: text('reviewer_comment'),
    reviewedBy: integer('reviewed_by').references(() => profiles.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at'),
    retryAttempts: integer('retry_attempts').notNull().default(0),
    lastError: text('last_error'),
    processingTimeMs: integer('processing_time_ms').notNull().default(0),
    tokenCount: integer('token_count').notNull().default(0),
    contentHash: text('content_hash').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('questions_batch_seq_idx').on(table.batchId, table.sequenceIndex),
    index('questions_org_review_idx').on(table.organizationId, table.reviewStatus),
    index('questions_hash_idx').on(table.organizationId, table.contentHash),
  ],
);

export const questionRevisions = pgTable(
  'question_revisions',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    editedBy: integer('edited_by').references(() => profiles.id, { onDelete: 'set null' }),
    previousDataJson: jsonb('previous_data_json').$type<Record<string, unknown>>().notNull(),
    newDataJson: jsonb('new_data_json').$type<Record<string, unknown>>().notNull(),
    reason: text('reason').notNull().default('Manual review update'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('question_revisions_q_idx').on(table.questionId)],
);

export const processingJobs = pgTable(
  'processing_jobs',
  {
    id: serial('id').primaryKey(),
    batchId: integer('batch_id')
      .references(() => batches.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    status: text('status').notNull().default('queued'), // queued | running | paused | completed | failed | cancelled
    concurrency: integer('concurrency').notNull().default(3),
    processedCount: integer('processed_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    lastCheckpointIndex: integer('last_checkpoint_index').notNull().default(0),
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('processing_jobs_batch_idx').on(table.batchId)],
);

export const processingAttempts = pgTable(
  'processing_attempts',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    batchId: integer('batch_id')
      .references(() => batches.id, { onDelete: 'cascade' })
      .notNull(),
    attemptNumber: integer('attempt_number').notNull().default(1),
    providerSlug: text('provider_slug').notNull(),
    modelId: text('model_id').notNull(),
    status: text('status').notNull(), // success | retryable_error | permanent_error
    errorType: text('error_type'),
    errorMessage: text('error_message'),
    durationMs: integer('duration_ms').notNull().default(0),
    promptTokens: integer('prompt_tokens').notNull().default(0),
    completionTokens: integer('completion_tokens').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('processing_attempts_batch_idx').on(table.batchId)],
);

export const usageRecords = pgTable(
  'usage_records',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    batchId: integer('batch_id').references(() => batches.id, { onDelete: 'set null' }),
    providerSlug: text('provider_slug').notNull(),
    modelId: text('model_id').notNull(),
    requestCount: integer('request_count').notNull().default(1),
    promptTokens: integer('prompt_tokens').notNull().default(0),
    completionTokens: integer('completion_tokens').notNull().default(0),
    totalTokens: integer('total_tokens').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('usage_records_org_created_idx').on(table.organizationId, table.createdAt),
    index('usage_records_user_idx').on(table.userId),
  ],
);

export const exportTemplates = pgTable(
  'export_templates',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    format: text('format').notNull().default('pdf'), // pdf | docx | xlsx | csv | json | txt | md | html
    configJson: jsonb('config_json')
      .$type<{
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
      }>()
      .notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('export_templates_org_idx').on(table.organizationId)],
);

export const exportJobs = pgTable('export_jobs', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => profiles.id, { onDelete: 'set null' }),
  batchId: integer('batch_id').references(() => batches.id, { onDelete: 'set null' }),
  format: text('format').notNull(),
  fileName: text('file_name').notNull(),
  questionCount: integer('question_count').notNull().default(0),
  status: text('status').notNull().default('completed'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // batch_completed | batch_failed | usage_warning | invitation | budget_alert
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    link: text('link'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_read_idx').on(table.userId, table.isRead)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_org_created_idx').on(table.organizationId, table.createdAt)],
);

// ============================================================================
// AI Question Paper Studio & Smart Test Creator Tables
// ============================================================================

export const studioCustomCategories = pgTable(
  'studio_custom_categories',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    kind: text('kind').notNull().default('exam'), // exam | subject
    categoryGroup: text('category_group').notNull().default('custom'), // school | competitive | custom
    name: text('name').notNull(),
    parentExam: text('parent_exam'),
    defaultDurationMin: integer('default_duration_min').notNull().default(60),
    defaultPositiveMarks: doublePrecision('default_positive_marks').notNull().default(1),
    defaultNegativeMarks: doublePrecision('default_negative_marks').notNull().default(0),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('studio_custom_cat_org_idx').on(table.organizationId, table.kind)],
);

export const studioExamTemplates = pgTable(
  'studio_exam_templates',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    examCategory: text('exam_category').notNull().default('competitive'), // school | competitive | custom
    examName: text('exam_name').notNull(),
    durationMinutes: integer('duration_minutes').notNull().default(120),
    totalMarks: doublePrecision('total_marks').notNull().default(100),
    negativeMarking: doublePrecision('negative_marking').notNull().default(0),
    headerTitle: text('header_title').notNull().default('Examination Question Paper'),
    instituteName: text('institute_name').notNull().default('Earthpuls Academy'),
    instructionsJson: jsonb('instructions_json').$type<string[]>().notNull().default([]),
    sectionsJson: jsonb('sections_json')
      .$type<
        Array<{
          id: string;
          name: string;
          questionType: string;
          questionCount: number;
          marksPerQuestion: number;
          negativeMarks: number;
          subject?: string;
        }>
      >()
      .notNull()
      .default([]),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('studio_exam_tpl_org_idx').on(table.organizationId)],
);

export const questionPapers = pgTable(
  'question_papers',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    paperCode: text('paper_code').notNull(),
    status: text('status').notNull().default('draft'), // draft | saved | published | archived
    examCategory: text('exam_category').notNull().default('competitive'), // school | competitive | custom
    examName: text('exam_name').notNull().default('BPSC'),
    boardOrClass: text('board_or_class').notNull().default('General'),
    subjectsJson: jsonb('subjects_json').$type<string[]>().notNull().default([]),
    chapterOrTopic: text('chapter_or_topic').notNull().default(''),
    language: text('language').notNull().default('Bilingual'),
    difficulty: text('difficulty').notNull().default('Mixed'),
    durationMinutes: integer('duration_minutes').notNull().default(120),
    totalMarks: doublePrecision('total_marks').notNull().default(100),
    positiveMarksDefault: doublePrecision('positive_marks_default').notNull().default(1),
    negativeMarksDefault: doublePrecision('negative_marks_default').notNull().default(0),
    instituteName: text('institute_name').notNull().default('Earthpuls Academy'),
    headerSubtitle: text('header_subtitle').notNull().default('Practice & Assessment Examination'),
    instructionsJson: jsonb('instructions_json').$type<string[]>().notNull().default([]),
    sectionsJson: jsonb('sections_json')
      .$type<Array<{ id: string; title: string; instructions?: string }>>()
      .notNull()
      .default([]),
    isPreviousYear: boolean('is_previous_year').notNull().default(false),
    examYear: text('exam_year').notNull().default(''),
    questionCount: integer('question_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('question_papers_org_status_idx').on(table.organizationId, table.status),
    index('question_papers_created_idx').on(table.createdAt),
  ],
);

export const paperQuestions = pgTable(
  'paper_questions',
  {
    id: serial('id').primaryKey(),
    paperId: integer('paper_id')
      .references(() => questionPapers.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    sectionId: text('section_id').notNull().default('sec-1'),
    sequenceIndex: integer('sequence_index').notNull().default(0),
    questionNumber: text('question_number').notNull().default('1'),
    questionType: text('question_type').notNull().default('single_mcq'),
    subject: text('subject').notNull().default('General Studies'),
    chapter: text('chapter').notNull().default(''),
    topic: text('topic').notNull().default(''),
    subtopic: text('subtopic').notNull().default(''),
    difficulty: text('difficulty').notNull().default('Medium'),
    language: text('language').notNull().default('English'),
    marks: doublePrecision('marks').notNull().default(1),
    negativeMarks: doublePrecision('negative_marks').notNull().default(0),
    questionText: text('question_text').notNull(),
    passageText: text('passage_text').notNull().default(''),
    optionsJson: jsonb('options_json')
      .$type<Array<{ key: string; text: string }>>()
      .notNull()
      .default([]),
    correctAnswer: text('correct_answer').notNull().default(''),
    explanation: text('explanation').notNull().default(''),
    diagramSvg: text('diagram_svg').notNull().default(''),
    sourceMode: text('source_mode').notNull().default('manual'), // paste | ai_generate | document_upload | manual | question_bank | pyq
    isPyq: boolean('is_pyq').notNull().default(false),
    pyqExamTag: text('pyq_exam_tag').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('paper_questions_paper_seq_idx').on(table.paperId, table.sequenceIndex),
    index('paper_questions_org_idx').on(table.organizationId, table.subject),
  ],
);

export const onlineTests = pgTable(
  'online_tests',
  {
    id: serial('id').primaryKey(),
    paperId: integer('paper_id')
      .references(() => questionPapers.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    shareCode: text('share_code').notNull().unique(),
    status: text('status').notNull().default('published'), // draft | published | closed
    durationMinutes: integer('duration_minutes').notNull().default(60),
    shuffleQuestions: boolean('shuffle_questions').notNull().default(false),
    shuffleOptions: boolean('shuffle_options').notNull().default(false),
    showResultImmediately: boolean('show_result_immediately').notNull().default(true),
    allowAnswerReview: boolean('allow_answer_review').notNull().default(true),
    passingScorePercent: doublePrecision('passing_score_percent').notNull().default(40),
    accessMode: text('access_mode').notNull().default('public_link'), // public_link | org_only
    startsAt: timestamp('starts_at'),
    endsAt: timestamp('ends_at'),
    attemptCount: integer('attempt_count').notNull().default(0),
    avgScorePercent: doublePrecision('avg_score_percent').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('online_tests_org_status_idx').on(table.organizationId, table.status),
  ],
);

export const testAttempts = pgTable(
  'test_attempts',
  {
    id: serial('id').primaryKey(),
    testId: integer('test_id')
      .references(() => onlineTests.id, { onDelete: 'cascade' })
      .notNull(),
    paperId: integer('paper_id')
      .references(() => questionPapers.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    studentName: text('student_name').notNull(),
    studentEmail: text('student_email').notNull().default(''),
    studentRollNo: text('student_roll_no').notNull().default(''),
    userId: integer('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    answersJson: jsonb('answers_json').$type<Record<string, string>>().notNull().default({}),
    scoreObtained: doublePrecision('score_obtained').notNull().default(0),
    maxScore: doublePrecision('max_score').notNull().default(0),
    percentage: doublePrecision('percentage').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    wrongCount: integer('wrong_count').notNull().default(0),
    unattemptedCount: integer('unattempted_count').notNull().default(0),
    timeSpentSeconds: integer('time_spent_seconds').notNull().default(0),
    passed: boolean('passed').notNull().default(false),
    questionResultsJson: jsonb('question_results_json')
      .$type<
        Array<{
          questionId: number;
          given: string;
          expected: string;
          isCorrect: boolean;
          marksAwarded: number;
        }>
      >()
      .notNull()
      .default([]),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  },
  (table) => [
    index('test_attempts_test_idx').on(table.testId),
    index('test_attempts_org_idx').on(table.organizationId, table.submittedAt),
  ],
);

