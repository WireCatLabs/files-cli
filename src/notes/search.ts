import { type NotesFound as NotesSearch, shownOf } from "@wirecat/cli-core"

export {
  type FoundNote as NoteHit,
  type LinkedRecord,
  type NotesFound as NotesSearch,
  searchNotes,
} from "@wirecat/cli-core"

export const searchText = (result: NotesSearch, offset = 0): string =>
  [
    ...(result.items.length === 0 ? [`No note holds "${result.query}". Run files sync if notes changed.`] : []),
    ...result.items.map(
      (hit) =>
        `${"key" in hit ? "key  " : ""}${hit.path ?? hit.ref}${hit.found_by.length === 1 && hit.found_by[0] === "meaning" ? "  (by meaning)" : ""}\n  ${hit.excerpt}`,
    ),
    ...[shownOf(result.items.length, offset, result.total)].filter((line) => line !== undefined),
    ...(result.hasMore ? ["More notes match; raise --limit or ask for --page with the next number."] : []),
    ...(result.linked.length === 0
      ? []
      : [
          "",
          "Linked from these notes",
          ...result.linked.map(
            ({ ref, name, notes }) => `  ${name ?? ref}  ${ref ?? "(nobody by that name yet)"}  (${notes})`,
          ),
        ]),
  ].join("\n")
