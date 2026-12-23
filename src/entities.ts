import { metaOf } from "@wirecat/cli-base/commands"
import { answerEntity, answerFields } from "@wirecat/cli-core"
import type { Command } from "commander"
import * as v from "valibot"

/** files' own answers, beyond cli-core's entities, as memo listed them. */
const OWN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  added_source: [
    "ref",
    "created",
    "duplicate_of",
    "title",
    "kind",
    "mime",
    "bytes",
    "chars",
    "truncated",
    "extractor",
    "read",
    "url",
    "kept",
    "searchable",
    "subjects",
  ],
  import_receipt: [
    "dry_run",
    "source",
    "created",
    "updated",
    "unchanged",
    "deleted",
    "refused",
    "errors",
    "by",
    "files",
    "skipped",
    "cut",
    "subject",
  ],
  notes_folder: ["id", "name", "path", "format", "kept_by"],
  person_note_links: ["person", "name", "files"],
  source_detail: [
    "ref",
    "title",
    "added",
    "kind",
    "url",
    "file_name",
    "mime",
    "bytes",
    "kept",
    "chars",
    "text",
    "text_truncated",
    "created_at",
    "updated_at",
    "subjects",
    "facts",
    "memories",
    "batches",
  ],
  source_mention: ["ref", "type", "name", "found_as"],
  source_preview: ["url", "title", "site", "description", "excerpt", "kind", "mime", "read", "chars", "truncated"],
  source_reader: [
    "id",
    "title",
    "provider",
    "available",
    "signed_in",
    "version",
    "model",
    "models",
    "needs_model",
    "leaves_computer",
    "reads_files",
    "chosen",
    "problem",
  ],
  source_reader_choice: ["reader", "model", "leaves_computer", "reads_files"],
  source_removal: ["ref", "removed", "copy_deleted", "facts", "memories"],
  source_suggestion: [
    "ref",
    "reader",
    "model",
    "leaves_computer",
    "reused",
    "batch",
    "fingerprint",
    "status",
    "owner_only",
    "facts",
    "dropped",
    "read_chars",
    "text_chars",
  ],
}

/**
 * Gives each command that answers one of files' own entities its fields, so cli-core's run() refuses a `--json=<field>`
 * the answer lacks instead of printing an empty item. cli-core reads the fields from the command, not from the program.
 */
export const declareOwnAnswers = (command: Command): void => {
  const entity = metaOf(command).output?.entity
  const fields = entity === undefined ? undefined : OWN_FIELDS[entity]
  if (entity !== undefined && fields !== undefined && answerFields(command) === undefined)
    answerEntity(
      command,
      entity,
      v.strictObject(Object.fromEntries(fields.map((field) => [field, v.optional(v.unknown())]))),
    )
  for (const child of command.commands) declareOwnAnswers(child)
}
