import { InvalidArgumentError } from "commander"

export const positive = (value: string): number => {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1) throw new InvalidArgumentError("a whole number above zero")
  return number
}

/** A whole number from `low` to `high`, both included. */
export const between = (low: number, high: number) => (value: string) => {
  const number = Number(value)
  if (!Number.isInteger(number) || number < low || number > high)
    throw new InvalidArgumentError(`a whole number, ${low} to ${high}`)
  return number
}

export const whole = (value: string): number => {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 0 || number > 100)
    throw new InvalidArgumentError("a whole number, 0 to 100")
  return number
}

export const oneOf =
  <T extends string>(values: readonly T[]) =>
  (value: string): T => {
    if (!(values as readonly string[]).includes(value)) throw new InvalidArgumentError(`choose ${values.join(", ")}`)
    return value as T
  }

/** A repeatable option: `--subject a --subject b`. */
export const collect = (value: string, previous: string[] = []): string[] => [...previous, value]
