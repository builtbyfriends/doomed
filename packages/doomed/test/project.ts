// An app made with the framework, handled the way its developer would: through files and commands.
import { generateKeyPairSync } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildExecutable } from "@doomed/cli/build";
import { loadProject } from "@doomed/cli/project";
import { endProcessesIn, endProcessesWithTests } from "./leftovers";
import { UpdateProxy } from "./proxy";

const FRAMEWORK = join(import.meta.dir, "..");
const PACKAGES_DIR = join(import.meta.dir, "..", "..");
const REPO_NODE_MODULES = join(import.meta.dir, "..", "..", "..", "node_modules");
const WORKSPACE_PACKAGES = ["protocol", "window", "sync", "ui", "updater", "web", "cli", "doomed"] as const;

function mapFrameworkFile(root: string, file: string): string {
  if (file === "runtime.ts") return join(root, "updater", "src", "runtime.ts");
  if (file === "messages.ts") return join(root, "window", "src", "messages.ts");
  if (file.startsWith("window/")) return join(root, "window", "src", file.slice("window/".length));
  if (file.startsWith("sync/")) return join(root, "sync", "src", file.slice("sync/".length));
  if (file.startsWith("ui/")) return join(root, "ui", "src", file.slice("ui/".length));
  if (file.startsWith("updater/")) return join(root, "updater", "src", file.slice("updater/".length));
  if (file.startsWith("web/")) return join(root, "web", "src", file.slice("web/".length));
  if (file.startsWith("protocol/")) return join(root, "protocol", "src", file.slice("protocol/".length));
  return join(root, file);
}

export const APP_NAME = "Sample";

async function freePort(): Promise<number> {
  const server = Bun.serve({ port: 0, hostname: "localhost", fetch: () => new Response() });
  const port = server.port!;
  await server.stop(true);
  return port;
}

export interface TestProjectOptions {
  command?: "build" | "dmg";
  entry?: string;
  /** Where the app's requests go. */
  server?: string;
  /** Builds with a copy of the framework, which `changeFramework` can then change. */
  ownFramework?: boolean;
}

export class TestProject {
  private server: Bun.Subprocess | undefined;
  private readonly copies: string[] = [];

  private constructor(
    readonly directory: string,
    /** What the app is built to connect to. It passes everything on to the real server. */
    readonly network: UpdateProxy,
    private readonly entry = "src/app.ts",
    private readonly framework = FRAMEWORK,
  ) {}

  /** Makes the app, starts its update server, and builds it with this code as its first version. */
  static async create(code: string, { command = "build", entry = "src/app.ts", server, ownFramework = false }: TestProjectOptions = {}): Promise<TestProject> {
    const directory = await mkdtemp(join(tmpdir(), "doomed-"));
    endProcessesWithTests(directory);
    const framework = ownFramework ? await mkdtemp(join(tmpdir(), "doomed-framework-")) : FRAMEWORK;
    const project = new TestProject(directory, new UpdateProxy(await freePort()), entry, framework);
    if (ownFramework) {
      project.copies.push(framework);
      for (const name of WORKSPACE_PACKAGES) {
        const dest = join(framework, name);
        await mkdir(dest, { recursive: true });
        for (const item of ["src", "bin", "docs", "skills", "AGENTS.md", "package.json", "tsconfig.json"]) {
          const from = join(PACKAGES_DIR, name, item);
          if (await Bun.file(from).exists().catch(() => false) || (await import("node:fs")).existsSync(from)) {
            await cp(from, join(dest, item), { recursive: true });
          }
        }
      }
      await mkdir(join(framework, "node_modules", "@doomed"), { recursive: true });
      for (const name of WORKSPACE_PACKAGES) {
        if (name === "doomed") await symlink(join(framework, "doomed"), join(framework, "node_modules", "doomed"), "junction");
        else await symlink(join(framework, name), join(framework, "node_modules", "@doomed", name), "junction");
      }
      for (const ext of ["typescript", "@types"]) {
        const from = join(REPO_NODE_MODULES, ext);
        if ((await import("node:fs")).existsSync(from)) {
          await symlink(from, join(framework, "node_modules", ext), "junction");
        }
      }
    }
    await Bun.write(
      join(directory, "doomed.config.ts"),
      `export default ${JSON.stringify({
        id: "dev.doomed.sample",
        name: APP_NAME,
        version: "1.0.0",
        entry,
        server,
        window: { width: 640, height: 480, background: 0x14141a },
        // Whatever the computer that runs the tests uses.
        design: { theme: "light" },
        updates: { server: project.network.url },
      })};`,
    );
    await Bun.write(join(directory, "tsconfig.json"), JSON.stringify({ compilerOptions: { jsx: "react-jsx", jsxImportSource: "doomed" } }));
    // What "bun install" does for an app that depends on the framework.
    await mkdir(join(directory, "node_modules"));
    await symlink(ownFramework ? join(framework, "doomed") : framework, join(directory, "node_modules", "doomed"), "junction");
    await project.write(code);
    await project.run(command);
    await project.startServer();
    return project;
  }

  private write(code: string): Promise<number> {
    return Bun.write(join(this.directory, this.entry), code);
  }

  private get cliEntry(): string {
    return this.framework === FRAMEWORK ? join(this.framework, "bin", "doomed.ts") : join(this.framework, "doomed", "bin", "doomed.ts");
  }

  private async run(...command: string[]): Promise<void> {
    const child = Bun.spawn([process.execPath, this.cliEntry, ...command], {
      cwd: this.directory,
      env: process.env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [exitCode, stdout, stderr] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
    if (exitCode !== 0) throw new Error(`doomed ${command.join(" ")} failed:\n${stdout}${stderr}`);
  }

  /** Builds the app as `doomed start` does, without opening it. */
  async buildForAgents(): Promise<void> {
    await buildExecutable(await loadProject(this.directory), false);
  }

  /** What a command of the CLI prints, also if it fails. */
  async command(args: string[], { env = {}, input = "" }: { env?: Record<string, string>; input?: string } = {}): Promise<string> {
    const child = Bun.spawn([process.execPath, this.cliEntry, ...args], {
      cwd: this.directory,
      env: { ...process.env, ...env },
      stdin: new Blob([input]),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr] = await Promise.all([child.stdout.text(), child.stderr.text(), child.exited]);
    return stdout + stderr;
  }

  async startServer(): Promise<void> {
    await this.stopServer();
    this.server = Bun.spawn([process.execPath, this.cliEntry, "server", "--port", `${this.network.serverPort}`], {
      cwd: this.directory,
      stdout: "ignore",
      stderr: "inherit",
    });
    await this.network.waitForServer();
  }

  async stopServer(): Promise<void> {
    this.server?.kill();
    await this.server?.exited;
  }

  /** Changes the app's code and pushes it with `doomed publish`. */
  async publish(code: string): Promise<void> {
    await this.write(code);
    await this.run("publish");
  }

  /** Changes a file of the framework, for the versions after this. */
  async changeFramework(file: string, change: (code: string) => string): Promise<void> {
    if (this.framework === FRAMEWORK) throw new Error("This project needs `ownFramework`");
    const path = mapFrameworkFile(this.framework, file);
    const code = await Bun.file(path).text();
    const changed = change(code);
    if (changed === code) throw new Error(`Nothing changed in ${file}`);
    await Bun.write(path, changed);
  }

  /** Someone who has everything that belongs to this project and its server, except for its private key. */
  async createAttacker(): Promise<TestProject> {
    const directory = await mkdtemp(join(tmpdir(), "doomed-attacker-"));
    this.copies.push(directory);
    await cp(this.directory, directory, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    await Bun.write(join(directory, "keys", "update-private.pem"), privateKey.export({ type: "pkcs8", format: "pem" }));
    await Bun.write(join(directory, "keys", "update-public.pem"), publicKey.export({ type: "spki", format: "pem" }));
    return new TestProject(directory, this.network, this.entry, this.framework);
  }

  built(file: string): string {
    return join(this.directory, "dist", file);
  }

  get executable(): string {
    return this.built(process.platform === "win32" ? `${APP_NAME}.exe` : APP_NAME);
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.stopServer();
    await this.network.stop();
    await endProcessesIn(this.directory);
    for (const directory of [this.directory, ...this.copies]) await rm(directory, { recursive: true, force: true });
  }
}
