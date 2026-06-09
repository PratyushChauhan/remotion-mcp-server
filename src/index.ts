import express from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { exec } from "child_process";
import { promisify } from "util";
import path from "path";
import fs from "fs/promises";
import { fileURLToPath } from "url";

const execAsync = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── Configuration ──────────────────────────────────────────────────────────
const PORT = process.env.REMOTION_MCP_PORT ? parseInt(process.env.REMOTION_MCP_PORT) : 3000;
const WORKSPACE_ROOT = process.env.REMOTION_WORKSPACE || path.join(__dirname, "../workspaces");
const OUTPUT_ROOT = process.env.REMOTION_OUTPUT || path.join(__dirname, "../output");

await fs.mkdir(WORKSPACE_ROOT, { recursive: true });
await fs.mkdir(OUTPUT_ROOT, { recursive: true });

// ─── State ──────────────────────────────────────────────────────────────────
interface Project {
  id: string;
  name: string;
  template: string;
  createdAt: string;
  path: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

interface RenderJob {
  id: string;
  projectId: string;
  composition: string;
  status: "pending" | "running" | "completed" | "failed";
  outputPath: string;
  progress: number;
  error?: string;
  startedAt?: string;
  completedAt?: string;
}

const projects = new Map<string, Project>();
const renderJobs = new Map<string, RenderJob>();
const activeTransports = new Map<string, SSEServerTransport>();

// ─── Template Registry ──────────────────────────────────────────────────────
interface Template {
  id: string;
  name: string;
  description: string;
  defaultParams: Record<string, unknown>;
  paramSchema: z.ZodSchema;
}

const templatesDir = path.join(__dirname, "../templates");

async function loadTemplates(): Promise<Template[]> {
  const entries = await fs.readdir(templatesDir, { withFileTypes: true });
  const templates: Template[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const metaPath = path.join(templatesDir, entry.name, "meta.json");
    try {
      const meta = JSON.parse(await fs.readFile(metaPath, "utf-8"));
      templates.push({
        id: entry.name,
        name: meta.name,
        description: meta.description,
        defaultParams: meta.defaultParams,
        paramSchema: buildSchemaFromMeta(meta.params),
      });
    } catch {
      // Skip invalid templates
    }
  }

  return templates;
}

function buildSchemaFromMeta(params: unknown[]): z.ZodSchema {
  const shape: Record<string, z.ZodType> = {};
  for (const param of params || []) {
    const p = param as Record<string, unknown>;
    let zodType: z.ZodType = z.string();
    if (p.type === "number") zodType = z.number();
    if (p.type === "boolean") zodType = z.boolean();
    if (p.type === "array") zodType = z.array(z.string());
    if (p.type === "object") zodType = z.record(z.string(), z.any());
    if (!p.required) zodType = zodType.optional();
    shape[p.name as string] = zodType;
  }
  return z.object(shape);
}

// ─── MCP Server ─────────────────────────────────────────────────────────────
const server = new Server(
  {
    name: "remotion-mcp-server",
    version: "0.1.0",
  },
  {
    capabilities: {
      resources: {},
      tools: {},
    },
  }
);

// Resources: Templates and Projects
server.setRequestHandler(ListResourcesRequestSchema, async () => {
  const templateList = await loadTemplates();
  const resources = [
    {
      uri: "remotion://templates",
      name: "Templates",
      mimeType: "application/json",
      description: "Available animation templates",
    },
    ...templateList.map((t) => ({
      uri: `remotion://templates/${t.id}`,
      name: t.name,
      mimeType: "application/json",
      description: t.description,
    })),
    ...Array.from(projects.values()).map((p) => ({
      uri: `remotion://projects/${p.id}`,
      name: p.name,
      mimeType: "application/json",
      description: `Project: ${p.name} (${p.template})`,
    })),
  ];

  return { resources };
});

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  const uri = request.params.uri;

  if (uri === "remotion://templates") {
    const templateList = await loadTemplates();
    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(templateList.map((t) => ({
            id: t.id,
            name: t.name,
            description: t.description,
            defaultParams: t.defaultParams,
          }))),
        },
      ],
    };
  }

  if (uri.startsWith("remotion://templates/")) {
    const templateId = uri.split("/").pop()!;
    const templateList = await loadTemplates();
    const template = templateList.find((t) => t.id === templateId);
    if (!template) throw new Error(`Template not found: ${templateId}`);

    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify({
            id: template.id,
            name: template.name,
            description: template.description,
            params: template.defaultParams,
          }),
        },
      ],
    };
  }

  if (uri.startsWith("remotion://projects/")) {
    const projectId = uri.split("/").pop()!;
    const project = projects.get(projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);

    return {
      contents: [
        {
          uri,
          mimeType: "application/json",
          text: JSON.stringify(project),
        },
      ],
    };
  }

  throw new Error(`Unknown resource: ${uri}`);
});

// ─── Tools ──────────────────────────────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "remotion_create_project",
        description: "Create a new Remotion project from a template",
        inputSchema: {
          type: "object" as const,
          properties: {
            name: { type: "string", description: "Project name (alphanumeric, hyphens)" },
            template: { type: "string", description: "Template ID (see remotion://templates)" },
            params: { type: "object", description: "Template-specific parameters" },
            width: { type: "number", default: 1920 },
            height: { type: "number", default: 1080 },
            fps: { type: "number", default: 30 },
            durationInFrames: { type: "number", default: 150 },
          },
          required: ["name", "template"],
        },
      },
      {
        name: "remotion_list_projects",
        description: "List all active projects",
        inputSchema: {
          type: "object" as const,
          properties: {},
        },
      },
      {
        name: "remotion_render",
        description: "Render a composition to video",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string", description: "Project ID" },
            composition: { type: "string", description: "Composition name" },
            outputFilename: { type: "string", description: "Output filename (e.g., video.mp4)" },
            quality: { type: "string", enum: ["draft", "medium", "high", "ultra"], default: "high" },
          },
          required: ["projectId", "composition", "outputFilename"],
        },
      },
      {
        name: "remotion_get_render_status",
        description: "Check render job status",
        inputSchema: {
          type: "object" as const,
          properties: {
            jobId: { type: "string", description: "Render job ID" },
          },
          required: ["jobId"],
        },
      },
      {
        name: "remotion_upload_asset",
        description: "Upload an asset (image, font, audio) to a project",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string", description: "Project ID" },
            filename: { type: "string", description: "Asset filename" },
            data: { type: "string", description: "Base64-encoded file data" },
          },
          required: ["projectId", "filename", "data"],
        },
      },
      {
        name: "remotion_preview",
        description: "Start dev server and return preview URL",
        inputSchema: {
          type: "object" as const,
          properties: {
            projectId: { type: "string", description: "Project ID" },
            port: { type: "number", default: 3001 },
          },
          required: ["projectId"],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  switch (name) {
    case "remotion_create_project": {
      const { name: projectName, template, params, width, height, fps, durationInFrames } = args as Record<string, unknown>;
      const id = uuidv4();
      const projectPath = path.join(WORKSPACE_ROOT, id);

      // Copy template
      const templatePath = path.join(templatesDir, template as string);
      await execAsync(`cp -r "${templatePath}" "${projectPath}"`);

      // Inject params into template
      const metaPath = path.join(templatePath, "meta.json");
      const meta = JSON.parse(await fs.readFile(metaPath, "utf-8"));
      const mergedParams = { ...meta.defaultParams, ...((params as Record<string, unknown>) || {}) };

      // Write params.json for the template loader
      await fs.writeFile(
        path.join(projectPath, "params.json"),
        JSON.stringify(mergedParams, null, 2)
      );

      // Update remotion.config if dimensions passed
      const configPath = path.join(projectPath, "remotion.config.ts");
      try {
        let config = await fs.readFile(configPath, "utf-8");
        if (width) config = config.replace(/defaultWidth: \d+/, `defaultWidth: ${width}`);
        if (height) config = config.replace(/defaultHeight: \d+/, `defaultHeight: ${height}`);
        if (fps) config = config.replace(/defaultFps: \d+/, `defaultFps: ${fps}`);
        await fs.writeFile(configPath, config);
      } catch {
        // Config may not exist in all templates
      }

      const project: Project = {
        id,
        name: projectName as string,
        template: template as string,
        createdAt: new Date().toISOString(),
        path: projectPath,
        width: (width as number) || 1920,
        height: (height as number) || 1080,
        fps: (fps as number) || 30,
        durationInFrames: (durationInFrames as number) || 150,
      };

      projects.set(id, project);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              projectId: id,
              name: projectName,
              template,
              path: projectPath,
              message: `Project "${projectName}" created. Use remotion_render to generate video.`,
            }),
          },
        ],
      };
    }

    case "remotion_list_projects": {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              Array.from(projects.values()).map((p) => ({
                id: p.id,
                name: p.name,
                template: p.template,
                createdAt: p.createdAt,
                width: p.width,
                height: p.height,
                fps: p.fps,
              })),
              null,
              2
            ),
          },
        ],
      };
    }

    case "remotion_render": {
      const { projectId, composition, outputFilename, quality } = args as Record<string, unknown>;
      const project = projects.get(projectId as string);
      if (!project) throw new Error(`Project not found: ${projectId}`);

      const jobId = uuidv4();
      const outputPath = path.join(OUTPUT_ROOT, outputFilename as string);
      await fs.mkdir(path.dirname(outputPath), { recursive: true });

      const job: RenderJob = {
        id: jobId,
        projectId: projectId as string,
        composition: composition as string,
        status: "pending",
        outputPath,
        progress: 0,
        startedAt: new Date().toISOString(),
      };

      renderJobs.set(jobId, job);

      // Start render in background
      const qualityFlags: Record<string, string> = {
        draft: "--jpeg-quality=60 -- concurrency=2",
        medium: "--jpeg-quality=80 --concurrency=4",
        high: "--jpeg-quality=90 --concurrency=8",
        ultra: "--jpeg-quality=100 --concurrency=16",
      };

      const flags = qualityFlags[(quality as string) || "high"] || qualityFlags.high;
      const cmd = `cd "${project.path}" && npx remotion render ${composition} "${outputPath}" ${flags}`;

      // Fire and forget with progress tracking
      (async () => {
        job.status = "running";
        try {
          const { stdout, stderr } = await execAsync(cmd, { timeout: 600000 });
          job.status = "completed";
          job.progress = 100;
          job.completedAt = new Date().toISOString();
          console.log(`[Render ${jobId}] Completed: ${outputPath}`);
          if (stderr) console.error(`[Render ${jobId}] stderr: ${stderr}`);
        } catch (error) {
          job.status = "failed";
          job.error = error instanceof Error ? error.message : String(error);
          console.error(`[Render ${jobId}] Failed:`, job.error);
        }
      })();

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              jobId,
              status: "running",
              outputPath,
              message: `Render started. Check status with remotion_get_render_status(jobId="${jobId}"). Output: ${outputPath}`,
            }),
          },
        ],
      };
    }

    case "remotion_get_render_status": {
      const { jobId } = args as Record<string, unknown>;
      const job = renderJobs.get(jobId as string);
      if (!job) throw new Error(`Render job not found: ${jobId}`);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                jobId: job.id,
                projectId: job.projectId,
                composition: job.composition,
                status: job.status,
                progress: job.progress,
                outputPath: job.outputPath,
                error: job.error,
                startedAt: job.startedAt,
                completedAt: job.completedAt,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    case "remotion_upload_asset": {
      const { projectId, filename, data } = args as Record<string, unknown>;
      const project = projects.get(projectId as string);
      if (!project) throw new Error(`Project not found: ${projectId}`);

      const assetsDir = path.join(project.path, "public", "assets");
      await fs.mkdir(assetsDir, { recursive: true });

      const filePath = path.join(assetsDir, filename as string);
      const buffer = Buffer.from(data as string, "base64");
      await fs.writeFile(filePath, buffer);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              projectId,
              filename,
              path: filePath,
              size: buffer.length,
              message: `Asset uploaded: ${filename}`,
            }),
          },
        ],
      };
    }

    case "remotion_preview": {
      const { projectId, port } = args as Record<string, unknown>;
      const project = projects.get(projectId as string);
      if (!project) throw new Error(`Project not found: ${projectId}`);

      const previewPort = (port as number) || 3001;
      // Start dev server in background
      const cmd = `cd "${project.path}" && npx remotion studio --port=${previewPort}`;
      const child = exec(cmd);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              projectId,
              previewUrl: `http://localhost:${previewPort}`,
              message: `Preview server started at http://localhost:${previewPort}. Stop with SIGTERM.`,
            }),
          },
        ],
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
});

// ─── Express Server ─────────────────────────────────────────────────────────
const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime(), projects: projects.size, jobs: renderJobs.size });
});

app.get("/sse", async (_req, res) => {
  const transport = new SSEServerTransport("/messages", res);
  const sessionId = uuidv4();
  activeTransports.set(sessionId, transport);

  res.on("close", () => {
    activeTransports.delete(sessionId);
  });

  await server.connect(transport);
});

app.post("/messages", async (req, res) => {
  const transport = Array.from(activeTransports.values())[0];
  if (!transport) {
    res.status(503).json({ error: "No active SSE connection" });
    return;
  }
  await transport.handlePostMessage(req, res);
});

app.listen(PORT, () => {
  console.log(`Remotion MCP Server running on http://localhost:${PORT}`);
  console.log(`SSE endpoint: http://localhost:${PORT}/sse`);
  console.log(`Health: http://localhost:${PORT}/health`);
  console.log(`Workspace: ${WORKSPACE_ROOT}`);
  console.log(`Output: ${OUTPUT_ROOT}`);
});
