import { IDENTITY } from "./identity.js"

/** How files names itself to the shared services: in their hints, their files and its errors. */
export const APP = IDENTITY

/** What cli-core records about each CLI that opens the shared store, so an upgrade can name files. */
export const STORE_CLIENT = { command: APP.command, version: APP.version }
