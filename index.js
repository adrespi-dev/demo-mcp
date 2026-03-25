import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CASE_ASSOCIATIONS,
  MOVEMENT_ASSOCIATIONS,
  CURRENT_PAGE_SCHEMA,
  PER_PAGE_SCHEMA,
  API_BASE_URL,
  DEFAULT_HEADERS,
} from "./constants.js";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

async function apiRequest(tenant, path, params = {}, options = {}) {
  const url = new URL(API_BASE_URL.replace("{tenant}", tenant) + path);
  const method = options.method || "GET";
  const headers = { ...DEFAULT_HEADERS, ...options.headers };

  let body = undefined;

  if (method === "GET") {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
  } else if (method === "POST" || method === "PUT" || method === "PATCH") {
    if (options.formData) {
      const form = new FormData();

      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null) continue;

        if (value instanceof File) {
          form.append(key, value, value.name);
        } else if (value instanceof Blob) {
          form.append(key, value, options.fileName || "upload.bin");
        } else {
          form.append(key, String(value));
        }
      }

      body = form;

      // fetch pondrá el boundary automáticamente
      delete headers["Content-Type"];
      delete headers["content-type"];
    } else if (options.formEncoded) {
      const form = new URLSearchParams();

      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          form.set(key, String(value));
        }
      }

      body = form.toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded; charset=UTF-8";
    } else {
      body = JSON.stringify(params);
      headers["Content-Type"] = "application/json";
    }
  }

  const response = await fetch(url.toString(), {
    method,
    headers,
    body,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `HTTP error ${response.status}: ${response.statusText}\n${errorText}`
    );
  }

  if (options.binary) {
    return Buffer.from(await response.arrayBuffer());
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return response.json();
  }

  return response.text();
}

function formatJsonResponse(data) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function createMcpServer() {
  const server = new McpServer({
    name: "casetracking",
    version: "1.0.0",
    description:
      "MCP para interactuar con el sistema de casetracking (CT para abreviar). " +
      "Que es un sistema legal de gestión de casos  utilizado por estudios jurídicos " +
      "para administrar sus causas, clientes, movimientos, etc.",
  });

  // search_cases
  server.registerTool(
    "search_cases",
    {
      description:
        "Obtiene una lista de causas de un tenant, opcionalmente filtradas por un término de búsqueda.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
        search_term: z
          .string()
          .optional()
          .describe("Término de búsqueda opcional para filtrar causas"),
        current_page: CURRENT_PAGE_SCHEMA,
        per_page: PER_PAGE_SCHEMA,
      },
    },
    async ({ tenant, search_term, current_page, per_page }) => {
      const data = await apiRequest(tenant, "/ct/cases.json", {
        associations: CASE_ASSOCIATIONS,
        current_page: current_page ?? 1,
        per_page,
        q: search_term,
      });

      return formatJsonResponse(data);
    }
  );

  server.registerTool(
    "get_case",
    {
      description: "Obtiene una causa específica por su ID para un tenant.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
        case_id: z.string().describe("ID de la causa a obtener"),
      },
    },
    async ({ tenant, case_id }) => {
      const data = await apiRequest(tenant, `/ct/cases/${case_id}.json`, {
        associations: CASE_ASSOCIATIONS,
      });

      return formatJsonResponse(data);
    }
  );

  server.registerTool(
    "get_movements",
    {
      description: "Obtiene los movimientos de una causa para un tenant.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
        case_id: z.string().describe("ID de la causa"),
        current_page: CURRENT_PAGE_SCHEMA,
        per_page: PER_PAGE_SCHEMA,
      },
    },
    async ({ tenant, case_id, current_page, per_page }) => {
      const data = await apiRequest(
        tenant,
        `/ct/cases/${case_id}/movements.json`,
        {
          associations: MOVEMENT_ASSOCIATIONS,
          current_page: current_page ?? 1,
          per_page,
        }
      );

      return formatJsonResponse(data);
    }
  );

  server.registerTool(
    "get_movement",
    {
      description: "Obtiene un movimiento específico por su ID para un tenant.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
        mov_id: z.string().describe("ID del movimiento a obtener"),
      },
    },
    async ({ tenant, mov_id }) => {
      const data = await apiRequest(tenant, `/ct/movements/${mov_id}.json`, {
        associations: MOVEMENT_ASSOCIATIONS,
      });

      return formatJsonResponse(data);
    }
  );

  server.registerTool(
    "get_attachment_pdf",
    {
      description: "Obtiene un attachment por ID y devuelve su PDF.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
        attachment_id: z.string().describe("ID del attachment a obtener"),
      },
    },
    async ({ tenant, attachment_id }) => {
      const buffer = await apiRequest(
        tenant,
        `/attachments/${attachment_id}/download`,
        {},
        {
          binary: true,
          headers: { Accept: "application/pdf" },
        }
      );

      const pdfBase64 = buffer.toString("base64");

      return formatJsonResponse({
        attachment_id,
        mime_type: "application/pdf",
        filename: `attachment_${attachment_id}.pdf`,
        data_base64: pdfBase64,
      });
    }
  );

  // get_all_courts
  server.registerTool(
    "get_all_courts",
    {
      description: "Obtiene todos los juzgados de un tenant.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
      },
    },
    async ({ tenant }) => {
      const data = await apiRequest(tenant, "/prm/courts.json", {
        per_page: 1000,
      });

      return formatJsonResponse(data);
    }
  );

  // create_case
  server.registerTool(
    "create_case",
    {
      description:
        "Crea una nueva causa. Si no conoces el ID del juzgado, primero usa get_all_courts para obtenerlo a partir del nombre del juzgado.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
        title: z.string().describe("Título de la causa"),
        code: z.string().describe("Código único de la causa"),
        court_id: z
          .number()
          .describe("ID numérico del juzgado (resuelve con get_all_courts si solo tienes el nombre)"),
      },
    },
    async ({ tenant, title, code, court_id }) => {
      const data = await apiRequest(
        tenant,
        "/ct/cases.json",
        { title, code, court_id },
        { method: "POST" }
      );

      return formatJsonResponse(data);
    }
  );

  server.registerTool(
    "create_movement",
    {
      description: "Crea un movimiento para una causa.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
        case_id: z.string().describe("ID de la causa donde crear el movimiento"),
        file: z.string().describe("Cuaderno del movimiento"),
        official_date: z.string().describe("Fecha oficial del movimiento"),
        title: z.string().describe("Título del movimiento"),
        description: z.string().describe("Descripción del movimiento"),
      },
    },
    async ({ tenant, case_id, file, official_date, title, description }) => {
      const data = await apiRequest(
        tenant,
        `/ct/cases/${case_id}/movements.json`,
        {
          file,
          official_date,
          title,
          description,
        },
        { method: "POST" }
      );

      return formatJsonResponse(data);
    }
  );

  server.registerTool(
    "create_attachment",
    {
      description:
        "Crea un attachment real para un movimiento enviando el archivo en multipart/form-data. Si el archivo ya existe en el sistema, es mejor usar un comentario simple con referencia al archivo para evitar duplicados. Para archivos inline usar el directorio C:\\Users\\adria\\Desktop\\temp_files_claude, de otra forma pasar la ruta completa.",
      inputSchema: {
        tenant: z.string().describe("Identificador del tenant (o ambiente)"),
        movement_id: z
          .string()
          .describe("ID del movimiento al que se le adjunta el archivo"),
        file_path: z.string().describe("Ruta local del archivo a adjuntar (puede ser una imagen, pdf, etc). Para archivos inline usar el directorio "
          + " usar C:\\Users\\adria\\Desktop\\temp_files_claude, de otra forma pasar la ruta"),
        comment_content: z
          .string()
          .optional()
          .describe("Texto opcional del comentario"),
        content_type: z
          .string()
          .optional()
          .describe("Tipo MIME del archivo, por defecto application/octet-stream"),
      },
    },
    async ({ tenant, movement_id, file_path, comment_content, content_type }) => {
      const fileBuffer = await readFile(file_path);
      const fileName = basename(file_path);
      const resolvedContentType = content_type ?? "application/octet-stream";

      const file = new File([fileBuffer], fileName, {
        type: resolvedContentType,
      });

      const data = await apiRequest(
        tenant,
        "/attachments",
        {
          "comment[content]": comment_content ?? "",
          "comment[commentable_id]": movement_id,
          "comment[commentable_type]": "Ct::Movement",
          "comment[comes_with_file_attachment]": "true",
          "attachment[filename]": fileName,
          "attachment[content_type]": resolvedContentType,
          "attachment[size]": fileBuffer.length,
          "attachment[file]": file,
        },
        {
          method: "POST",
          formData: true,
          headers: {
            Accept: "*/*",
            "X-Requested-With": "XMLHttpRequest",
          },
          fileName,
        }
      );

      return formatJsonResponse({
        uploaded_file: {
          file_path,
          filename: fileName,
          content_type: resolvedContentType,
          size: fileBuffer.length,
        },
        response: data,
      });
    }
  );

  return server;
}

async function main() {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal MCP error:", err);
  process.exit(1);
});