import { snakeKeysKeeping } from "@wirecat/cli-core/cli"

/** Every key snake_case, except under a note's front matter or an email's headers: the owner's or a provider's words. */
export const snakeKeys = snakeKeysKeeping(["front_matter", "metadata", "headers"])
