import { InvalidArgumentError } from "commander"

export const positive = (value: string): number => {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1) throw new InvalidArgumentError("a whole number above zero")
  return number
}

export const collect = (value: string, previous: string[] = []): string[] => [...previous, value]

export const between = (low: number, high: number, what: string) => (value: string) => {
  const number = Number(value)
  if (!Number.isInteger(number) || number < low || number > high)
    throw new InvalidArgumentError(`${what}: a whole number, ${low} to ${high}`)
  return number
}
