CREATE TABLE "ai_models" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider_slug" text NOT NULL,
	"model_id" text NOT NULL,
	"display_name" text NOT NULL,
	"category" text DEFAULT 'general' NOT NULL,
	"context_window" integer DEFAULT 128000 NOT NULL,
	"input_cost_per_1k" double precision DEFAULT 0.00015 NOT NULL,
	"output_cost_per_1k" double precision DEFAULT 0.0006 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_providers" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"priority" integer DEFAULT 1 NOT NULL,
	"default_model" text NOT NULL,
	"math_model" text NOT NULL,
	"ocr_model" text NOT NULL,
	"fallback_provider" text,
	"timeout_ms" integer DEFAULT 30000 NOT NULL,
	"max_concurrency" integer DEFAULT 3 NOT NULL,
	"monthly_budget_usd" double precision DEFAULT 200 NOT NULL,
	"env_key_name" text NOT NULL,
	"last_health_status" text DEFAULT 'unknown' NOT NULL,
	"last_health_checked_at" timestamp,
	"last_error" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"user_id" integer,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"details_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ip_address" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "batches" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"created_by" integer,
	"assigned_to" integer,
	"title" text NOT NULL,
	"subject" text DEFAULT 'General Knowledge' NOT NULL,
	"solution_length" text DEFAULT 'Normal Explanation' NOT NULL,
	"output_language" text DEFAULT 'Same as original question' NOT NULL,
	"answer_format" text DEFAULT '(A) Option Text' NOT NULL,
	"option_format" text DEFAULT '(A) (B) (C) (D)' NOT NULL,
	"numbering_style" text DEFAULT 'preserve' NOT NULL,
	"math_notation" text DEFAULT 'latex' NOT NULL,
	"difficulty_target" text DEFAULT 'auto' NOT NULL,
	"source_citation_required" boolean DEFAULT false NOT NULL,
	"ai_provider" text DEFAULT 'gemini' NOT NULL,
	"ai_model" text DEFAULT 'gemini-4-hydrogen' NOT NULL,
	"prompt_template_id" integer,
	"prompt_version" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"total_questions" integer DEFAULT 0 NOT NULL,
	"completed_questions" integer DEFAULT 0 NOT NULL,
	"failed_questions" integer DEFAULT 0 NOT NULL,
	"review_questions" integer DEFAULT 0 NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
	"avg_processing_ms" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "export_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"user_id" integer,
	"batch_id" integer,
	"format" text NOT NULL,
	"file_name" text NOT NULL,
	"question_count" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "export_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"created_by" integer,
	"name" text NOT NULL,
	"format" text DEFAULT 'pdf' NOT NULL,
	"config_json" jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"email" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"token" text NOT NULL,
	"invited_by" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"link" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "online_tests" (
	"id" serial PRIMARY KEY NOT NULL,
	"paper_id" integer NOT NULL,
	"organization_id" integer NOT NULL,
	"created_by" integer,
	"title" text NOT NULL,
	"share_code" text NOT NULL,
	"status" text DEFAULT 'published' NOT NULL,
	"duration_minutes" integer DEFAULT 60 NOT NULL,
	"shuffle_questions" boolean DEFAULT false NOT NULL,
	"shuffle_options" boolean DEFAULT false NOT NULL,
	"show_result_immediately" boolean DEFAULT true NOT NULL,
	"allow_answer_review" boolean DEFAULT true NOT NULL,
	"passing_score_percent" double precision DEFAULT 40 NOT NULL,
	"access_mode" text DEFAULT 'public_link' NOT NULL,
	"starts_at" timestamp,
	"ends_at" timestamp,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"avg_score_percent" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "online_tests_share_code_unique" UNIQUE("share_code")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text DEFAULT 'Earthpuls' NOT NULL,
	"slug" text NOT NULL,
	"tagline" text DEFAULT 'AI MCQ Processing & Exam Publishing Platform' NOT NULL,
	"logo_url" text,
	"primary_color" text DEFAULT '#0D9488' NOT NULL,
	"watermark_text" text DEFAULT 'Earthpuls' NOT NULL,
	"settings_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "paper_questions" (
	"id" serial PRIMARY KEY NOT NULL,
	"paper_id" integer NOT NULL,
	"organization_id" integer NOT NULL,
	"section_id" text DEFAULT 'sec-1' NOT NULL,
	"sequence_index" integer DEFAULT 0 NOT NULL,
	"question_number" text DEFAULT '1' NOT NULL,
	"question_type" text DEFAULT 'single_mcq' NOT NULL,
	"subject" text DEFAULT 'General Studies' NOT NULL,
	"chapter" text DEFAULT '' NOT NULL,
	"topic" text DEFAULT '' NOT NULL,
	"subtopic" text DEFAULT '' NOT NULL,
	"difficulty" text DEFAULT 'Medium' NOT NULL,
	"language" text DEFAULT 'English' NOT NULL,
	"marks" double precision DEFAULT 1 NOT NULL,
	"negative_marks" double precision DEFAULT 0 NOT NULL,
	"question_text" text NOT NULL,
	"passage_text" text DEFAULT '' NOT NULL,
	"options_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"correct_answer" text DEFAULT '' NOT NULL,
	"explanation" text DEFAULT '' NOT NULL,
	"diagram_svg" text DEFAULT '' NOT NULL,
	"source_mode" text DEFAULT 'manual' NOT NULL,
	"is_pyq" boolean DEFAULT false NOT NULL,
	"pyq_exam_tag" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "password_resets" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "password_resets_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "processing_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"question_id" integer NOT NULL,
	"batch_id" integer NOT NULL,
	"attempt_number" integer DEFAULT 1 NOT NULL,
	"provider_slug" text NOT NULL,
	"model_id" text NOT NULL,
	"status" text NOT NULL,
	"error_type" text,
	"error_message" text,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"prompt_tokens" integer DEFAULT 0 NOT NULL,
	"completion_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "processing_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"batch_id" integer NOT NULL,
	"organization_id" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"concurrency" integer DEFAULT 3 NOT NULL,
	"processed_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"last_checkpoint_index" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "processing_jobs_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"display_name" text NOT NULL,
	"avatar_url" text,
	"password_hash" text,
	"role" text DEFAULT 'member' NOT NULL,
	"organization_id" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"email_verified" boolean DEFAULT true NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"preferences_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"notification_prefs_json" jsonb DEFAULT '{"batchCompletion":true,"batchFailure":true,"usageLimitWarning":true,"teamInvitations":true,"apiBudgetAlerts":true}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_uid_unique" UNIQUE("uid"),
	CONSTRAINT "profiles_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "prompt_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"created_by" integer,
	"name" text NOT NULL,
	"category" text DEFAULT 'General' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"content" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_shared" boolean DEFAULT true NOT NULL,
	"current_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prompt_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"prompt_id" integer NOT NULL,
	"version_number" integer NOT NULL,
	"content" text NOT NULL,
	"change_note" text DEFAULT 'Initial version' NOT NULL,
	"created_by" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_papers" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"created_by" integer,
	"title" text NOT NULL,
	"paper_code" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"exam_category" text DEFAULT 'competitive' NOT NULL,
	"exam_name" text DEFAULT 'BPSC' NOT NULL,
	"board_or_class" text DEFAULT 'General' NOT NULL,
	"subjects_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"chapter_or_topic" text DEFAULT '' NOT NULL,
	"language" text DEFAULT 'Bilingual' NOT NULL,
	"difficulty" text DEFAULT 'Mixed' NOT NULL,
	"duration_minutes" integer DEFAULT 120 NOT NULL,
	"total_marks" double precision DEFAULT 100 NOT NULL,
	"positive_marks_default" double precision DEFAULT 1 NOT NULL,
	"negative_marks_default" double precision DEFAULT 0 NOT NULL,
	"institute_name" text DEFAULT 'Earthpuls Academy' NOT NULL,
	"header_subtitle" text DEFAULT 'Practice & Assessment Examination' NOT NULL,
	"instructions_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sections_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_previous_year" boolean DEFAULT false NOT NULL,
	"exam_year" text DEFAULT '' NOT NULL,
	"question_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_revisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"question_id" integer NOT NULL,
	"edited_by" integer,
	"previous_data_json" jsonb NOT NULL,
	"new_data_json" jsonb NOT NULL,
	"reason" text DEFAULT 'Manual review update' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "questions" (
	"id" serial PRIMARY KEY NOT NULL,
	"batch_id" integer NOT NULL,
	"organization_id" integer NOT NULL,
	"original_number" text NOT NULL,
	"sequence_index" integer NOT NULL,
	"original_text" text NOT NULL,
	"formatted_text" text,
	"original_options_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"formatted_options_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"detected_language" text DEFAULT 'English' NOT NULL,
	"detected_subject" text DEFAULT 'General Knowledge' NOT NULL,
	"topic" text DEFAULT 'General' NOT NULL,
	"difficulty" text DEFAULT 'Medium' NOT NULL,
	"source_page" integer,
	"validation_warnings_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"processing_status" text DEFAULT 'pending' NOT NULL,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"correct_option" text,
	"correct_answer_text" text,
	"explanation" text,
	"source_references_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reviewer_comment" text,
	"reviewed_by" integer,
	"reviewed_at" timestamp,
	"retry_attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"processing_time_ms" integer DEFAULT 0 NOT NULL,
	"token_count" integer DEFAULT 0 NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "studio_custom_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"created_by" integer,
	"kind" text DEFAULT 'exam' NOT NULL,
	"category_group" text DEFAULT 'custom' NOT NULL,
	"name" text NOT NULL,
	"parent_exam" text,
	"default_duration_min" integer DEFAULT 60 NOT NULL,
	"default_positive_marks" double precision DEFAULT 1 NOT NULL,
	"default_negative_marks" double precision DEFAULT 0 NOT NULL,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "studio_exam_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"created_by" integer,
	"name" text NOT NULL,
	"exam_category" text DEFAULT 'competitive' NOT NULL,
	"exam_name" text NOT NULL,
	"duration_minutes" integer DEFAULT 120 NOT NULL,
	"total_marks" double precision DEFAULT 100 NOT NULL,
	"negative_marking" double precision DEFAULT 0 NOT NULL,
	"header_title" text DEFAULT 'Examination Question Paper' NOT NULL,
	"institute_name" text DEFAULT 'Earthpuls Academy' NOT NULL,
	"instructions_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sections_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "test_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"test_id" integer NOT NULL,
	"paper_id" integer NOT NULL,
	"organization_id" integer NOT NULL,
	"student_name" text NOT NULL,
	"student_email" text DEFAULT '' NOT NULL,
	"student_roll_no" text DEFAULT '' NOT NULL,
	"user_id" integer,
	"answers_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"score_obtained" double precision DEFAULT 0 NOT NULL,
	"max_score" double precision DEFAULT 0 NOT NULL,
	"percentage" double precision DEFAULT 0 NOT NULL,
	"correct_count" integer DEFAULT 0 NOT NULL,
	"wrong_count" integer DEFAULT 0 NOT NULL,
	"unattempted_count" integer DEFAULT 0 NOT NULL,
	"time_spent_seconds" integer DEFAULT 0 NOT NULL,
	"passed" boolean DEFAULT false NOT NULL,
	"question_results_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"submitted_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "uploaded_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"uploaded_by" integer,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"file_size_bytes" integer NOT NULL,
	"page_count" integer DEFAULT 1 NOT NULL,
	"extraction_mode" text DEFAULT 'auto' NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"raw_text" text DEFAULT '' NOT NULL,
	"extracted_pages_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"low_confidence_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usage_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_id" integer NOT NULL,
	"user_id" integer,
	"batch_id" integer,
	"provider_slug" text NOT NULL,
	"model_id" text NOT NULL,
	"request_count" integer DEFAULT 1 NOT NULL,
	"prompt_tokens" integer DEFAULT 0 NOT NULL,
	"completion_tokens" integer DEFAULT 0 NOT NULL,
	"total_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_limits" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"daily_question_limit" integer DEFAULT 500 NOT NULL,
	"monthly_question_limit" integer DEFAULT 10000 NOT NULL,
	"api_request_limit" integer DEFAULT 5000 NOT NULL,
	"token_usage_limit" integer DEFAULT 5000000 NOT NULL,
	"max_batch_size" integer DEFAULT 1000 NOT NULL,
	"pdf_upload_limit_mb" integer DEFAULT 25 NOT NULL,
	"monthly_api_budget_usd" double precision DEFAULT 100 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_limits_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "api_providers" ADD CONSTRAINT "api_providers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_assigned_to_profiles_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_prompt_template_id_prompt_templates_id_fk" FOREIGN KEY ("prompt_template_id") REFERENCES "public"."prompt_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_templates" ADD CONSTRAINT "export_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_templates" ADD CONSTRAINT "export_templates_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_profiles_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_tests" ADD CONSTRAINT "online_tests_paper_id_question_papers_id_fk" FOREIGN KEY ("paper_id") REFERENCES "public"."question_papers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_tests" ADD CONSTRAINT "online_tests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_tests" ADD CONSTRAINT "online_tests_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paper_questions" ADD CONSTRAINT "paper_questions_paper_id_question_papers_id_fk" FOREIGN KEY ("paper_id") REFERENCES "public"."question_papers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paper_questions" ADD CONSTRAINT "paper_questions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_attempts" ADD CONSTRAINT "processing_attempts_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_attempts" ADD CONSTRAINT "processing_attempts_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_templates" ADD CONSTRAINT "prompt_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_templates" ADD CONSTRAINT "prompt_templates_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_prompt_id_prompt_templates_id_fk" FOREIGN KEY ("prompt_id") REFERENCES "public"."prompt_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_papers" ADD CONSTRAINT "question_papers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_papers" ADD CONSTRAINT "question_papers_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_revisions" ADD CONSTRAINT "question_revisions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_revisions" ADD CONSTRAINT "question_revisions_edited_by_profiles_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_reviewed_by_profiles_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_custom_categories" ADD CONSTRAINT "studio_custom_categories_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_custom_categories" ADD CONSTRAINT "studio_custom_categories_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_exam_templates" ADD CONSTRAINT "studio_exam_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_exam_templates" ADD CONSTRAINT "studio_exam_templates_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_test_id_online_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."online_tests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_paper_id_question_papers_id_fk" FOREIGN KEY ("paper_id") REFERENCES "public"."question_papers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_attempts" ADD CONSTRAINT "test_attempts_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploaded_documents" ADD CONSTRAINT "uploaded_documents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploaded_documents" ADD CONSTRAINT "uploaded_documents_uploaded_by_profiles_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_limits" ADD CONSTRAINT "user_limits_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_models_provider_model_idx" ON "ai_models" USING btree ("provider_slug","model_id");--> statement-breakpoint
CREATE UNIQUE INDEX "api_providers_org_slug_idx" ON "api_providers" USING btree ("organization_id","slug");--> statement-breakpoint
CREATE INDEX "audit_logs_org_created_idx" ON "audit_logs" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "batches_org_status_idx" ON "batches" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "batches_created_idx" ON "batches" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "export_templates_org_idx" ON "export_templates" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "invitations_org_email_idx" ON "invitations" USING btree ("organization_id","email");--> statement-breakpoint
CREATE INDEX "notifications_user_read_idx" ON "notifications" USING btree ("user_id","is_read");--> statement-breakpoint
CREATE INDEX "online_tests_org_status_idx" ON "online_tests" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "paper_questions_paper_seq_idx" ON "paper_questions" USING btree ("paper_id","sequence_index");--> statement-breakpoint
CREATE INDEX "paper_questions_org_idx" ON "paper_questions" USING btree ("organization_id","subject");--> statement-breakpoint
CREATE INDEX "processing_attempts_batch_idx" ON "processing_attempts" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "processing_jobs_batch_idx" ON "processing_jobs" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "profiles_org_idx" ON "profiles" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "profiles_role_idx" ON "profiles" USING btree ("role");--> statement-breakpoint
CREATE INDEX "prompt_templates_org_idx" ON "prompt_templates" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "prompt_versions_prompt_idx" ON "prompt_versions" USING btree ("prompt_id");--> statement-breakpoint
CREATE INDEX "question_papers_org_status_idx" ON "question_papers" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "question_papers_created_idx" ON "question_papers" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "question_revisions_q_idx" ON "question_revisions" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "questions_batch_seq_idx" ON "questions" USING btree ("batch_id","sequence_index");--> statement-breakpoint
CREATE INDEX "questions_org_review_idx" ON "questions" USING btree ("organization_id","review_status");--> statement-breakpoint
CREATE INDEX "questions_hash_idx" ON "questions" USING btree ("organization_id","content_hash");--> statement-breakpoint
CREATE INDEX "studio_custom_cat_org_idx" ON "studio_custom_categories" USING btree ("organization_id","kind");--> statement-breakpoint
CREATE INDEX "studio_exam_tpl_org_idx" ON "studio_exam_templates" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "test_attempts_test_idx" ON "test_attempts" USING btree ("test_id");--> statement-breakpoint
CREATE INDEX "test_attempts_org_idx" ON "test_attempts" USING btree ("organization_id","submitted_at");--> statement-breakpoint
CREATE INDEX "uploaded_documents_org_idx" ON "uploaded_documents" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "usage_records_org_created_idx" ON "usage_records" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "usage_records_user_idx" ON "usage_records" USING btree ("user_id");