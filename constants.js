import { z } from "zod";

export const CASE_ASSOCIATIONS = "client,matter,court,{case_users>[user,case_role]},case_type,"
  + "internal_state,time_entries,case_subtype,portfolio";

export const MOVEMENT_ASSOCIATIONS = "{comments>[attachments,events]},creator";

export const CURRENT_PAGE_SCHEMA = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("Página actual opcional (por defecto 1)");

export const PER_PAGE_SCHEMA = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("Cantidad de resultados por página opcional");

export const API_BASE_URL = "http://{tenant}.legaltech.localhost:8080";

export const DEFAULT_HEADERS = {
  "AUTHTOKEN": "1234",
};
