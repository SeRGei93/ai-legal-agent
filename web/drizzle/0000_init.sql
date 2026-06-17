CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "chunks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"version_id" bigint NOT NULL,
	"document_id" bigint NOT NULL,
	"chunk_index" integer NOT NULL,
	"title" text,
	"heading_path" text,
	"article_number" varchar(50),
	"content" text NOT NULL,
	"char_start" integer,
	"char_end" integer,
	"char_count" integer,
	"embedding" vector(2000),
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "unique_chunk_index" UNIQUE("version_id","chunk_index")
);
--> statement-breakpoint
CREATE TABLE "document_domains" (
	"document_id" bigint NOT NULL,
	"domain_id" integer NOT NULL,
	CONSTRAINT "document_domains_document_id_domain_id_pk" PRIMARY KEY("document_id","domain_id")
);
--> statement-breakpoint
CREATE TABLE "document_texts" (
	"version_id" bigint PRIMARY KEY NOT NULL,
	"full_text" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "document_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"document_id" bigint NOT NULL,
	"version_label" varchar(500) NOT NULL,
	"status" varchar(20) DEFAULT 'current' NOT NULL,
	"in_force_from" date,
	"in_force_to" date,
	"supersedes_id" bigint,
	"amending_act" varchar(500),
	"source_upload_id" bigint,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"regnum" varchar(500) NOT NULL,
	"name" varchar(1000) NOT NULL,
	"adoption_date" varchar(100),
	"doc_number" varchar(200),
	"repealed" boolean DEFAULT false NOT NULL,
	"repealed_at" date,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "documents_regnum_unique" UNIQUE("regnum")
);
--> statement-breakpoint
CREATE TABLE "domains" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" varchar(100) NOT NULL,
	"name" varchar(500) NOT NULL,
	"description" text,
	CONSTRAINT "domains_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"email" text,
	"role" text DEFAULT 'user' NOT NULL,
	"invited_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp,
	"used_at" timestamp,
	"used_by_user_id" text,
	CONSTRAINT "invites_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "message_ratings" (
	"message_id" text PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"user_id" text,
	"rating" boolean,
	"llm_model" varchar(255),
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "models" (
	"id" serial PRIMARY KEY NOT NULL,
	"model_id" varchar(255) NOT NULL,
	"label" varchar(255),
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "models_model_id_unique" UNIQUE("model_id")
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" varchar(200) PRIMARY KEY NOT NULL,
	"value" text,
	"is_encrypted" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"original_filename" varchar(1000) NOT NULL,
	"stored_path" varchar(1000),
	"mime_type" varchar(200),
	"size_bytes" bigint,
	"title" varchar(1000),
	"markdown" text,
	"content_hash" varchar(64),
	"doc_number" varchar(200),
	"status" varchar(50) DEFAULT 'pending' NOT NULL,
	"reject_reason" text,
	"error" text,
	"document_id" bigint,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	"role" text DEFAULT 'user',
	"banned" boolean,
	"ban_reason" text,
	"ban_expires" timestamp,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_version_id_document_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."document_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_domains" ADD CONSTRAINT "document_domains_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_domains" ADD CONSTRAINT "document_domains_domain_id_domains_id_fk" FOREIGN KEY ("domain_id") REFERENCES "public"."domains"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_texts" ADD CONSTRAINT "document_texts_version_id_document_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."document_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_supersedes_id_document_versions_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."document_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_chunks_version_id" ON "chunks" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "idx_chunks_document_id" ON "chunks" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "idx_chunks_content" ON "chunks" USING gin (to_tsvector('russian', "content"));--> statement-breakpoint
CREATE INDEX "idx_chunks_embedding" ON "chunks" USING hnsw ("embedding" vector_cosine_ops) WITH (m=32,ef_construction=128);--> statement-breakpoint
CREATE INDEX "idx_document_domains_domain" ON "document_domains" USING btree ("domain_id");--> statement-breakpoint
CREATE INDEX "idx_document_domains_document" ON "document_domains" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "idx_document_versions_document" ON "document_versions" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "idx_document_versions_status" ON "document_versions" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_document_versions_current" ON "document_versions" USING btree ("document_id") WHERE "document_versions"."status" = 'current';--> statement-breakpoint
CREATE INDEX "idx_documents_regnum" ON "documents" USING btree ("regnum");--> statement-breakpoint
CREATE INDEX "idx_documents_adoption_date" ON "documents" USING btree ("adoption_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_message_ratings_thread" ON "message_ratings" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "idx_uploads_status" ON "uploads" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_uploads_user_id" ON "uploads" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_uploads_created_at" ON "uploads" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_uploads_content_hash" ON "uploads" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "idx_uploads_doc_number" ON "uploads" USING btree ("doc_number");