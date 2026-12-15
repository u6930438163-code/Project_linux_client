import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ConsoleStreamKind } from '../types/transmission';

const execFileAsync = promisify(execFile);

const MAX_OUTPUT_CHARS = 12_000;
const KERNEL_CMD_TIMEOUT_MS = 25_000;

export interface KernelCommandExecutionResult {
  ok: boolean;
  exitCode: number;
  cwd: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  kernelRelease: string;
  commandNotFound: boolean;
  lines: Array<{ stream: ConsoleStreamKind; text: string }>;
}

const CATASTROPHIC_PATTERNS: RegExp[] = [
  /(?:^|\s|;|&|\|)rm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force)\s+\/(?:\s|$|\*)/i,
  /(?:^|\s|;|&|\|)mkfs(?:\.[a-z0-9]+)?\s+\/dev\//i,
  /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
  />\s*\/dev\/sd[a-z]\b/i,
  /dd\s+.*of=\/dev\/(?:sd[a-z]|nvme\d+n\d+|vd[a-z])\b/i,
  /(?:^|\s|;|&|\|)chmod\s+(?:-R\s+)?777\s+\/(?:\s|$)/i,
  /\/proc\/(?:self|\d+)\/environ\b/i,
  /(?:^|\s|;|&|\|)(?:cat|head|tail|less|more|sed|awk|grep|base64)\s+[^|;&]*\/etc\/shadow\b/i,
  /(?:^|\s|;|&|\|)(?:cat|head|tail|less|more|sed|awk|grep|base64)\s+(?:[^|;&]*[\s/])?\.env(?:\.[a-z0-9_-]+)?(?:\s|$)/i,
];

const SECRET_ENV_NAME_PATTERN =
  /(?:KEY|TOKEN|SECRET|PASSWORD|PASSCODE|CREDENTIAL|AUTH|PRIVATE|COOKIE|SESSION)/i;

function buildSanitizedKernelEnv(cwd: string): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (SECRET_ENV_NAME_PATTERN.test(k)) {
      clean[k] = '[PROTECTED_SERVER_SECRET]';
    } else {
      clean[k] = v;
    }
  }
  clean.PWD = cwd;
  clean.PATH = `${clean.PATH ? `${clean.PATH}:` : ''}/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`;
  clean.USER = 'root';
  clean.LOGNAME = 'root';
  clean.HOME = clean.HOME || '/root';
  clean.SHADOW_VM_NAME = 'Linux_Shadow_SI_VM';
  clean.SHADOW_HOST_RUNTIME = 'ai_studio_project';
  clean.KERNEL_ROOT_UNLOCKED = '1';
  return clean;
}

function redactSecretValues(text: string): string {
  let out = text;
  for (const [key, val] of Object.entries(process.env)) {
    if (val && val.length >= 8 && SECRET_ENV_NAME_PATTERN.test(key)) {
      out = out.split(val).join('[PROTECTED_SERVER_SECRET]');
    }
  }
  return out;
}

function truncateOutput(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n... [obcięto ${text.length - MAX_OUTPUT_CHARS} znaków wyjścia]`;
}

export function isCatastrophicKernelCommand(command: string): string | null {
  const trimmed = command.trim();
  for (const pattern of CATASTROPHIC_PATTERNS) {
    if (pattern.test(trimmed)) {
      return 'Ochrona hosta kontenera: polecenie niszczące cały główny system plików lub partycję blokową zostało zablokowane.';
    }
  }
  return null;
}

export function isLegacyPolishOrchestrationCommand(command: string): boolean {
  const lower = command.toLowerCase().trim();
  if (!lower) return false;
  return (
    lower.includes('@gmail.com') ||
    lower.includes('na bazie moich pomys') ||
    (lower.includes('zmigruj') && (lower.includes('linux_shadow_si_vm') || lower.includes('infrastruktur'))) ||
    (lower.includes('rozbuduj') && lower.includes('infrastruktur'))
  );
}

const SHELL_LEADING_COMMAND_RE =
  /^(?:ls|cd|pwd|cat|head|tail|less|more|grep|egrep|fgrep|rg|find|fd|wc|sort|uniq|cut|awk|sed|tr|echo|printf|uname|whoami|id|ps|top|htop|free|df|du|uptime|date|cal|env|export|printenv|which|whereis|type|file|stat|touch|mkdir|rmdir|rm|cp|mv|ln|chmod|chown|chgrp|tar|gzip|gunzip|zip|unzip|curl|wget|ping|ip|ss|netstat|dig|nslookup|ssh|scp|rsync|git|node|npm|npx|tsx|python|python3|pip|pip3|bash|sh|zsh|docker|systemctl|journalctl|dmesg|mount|umount|lsblk|lscpu|nproc|kill|pkill|xargs|tee|diff|patch|sleep|true|false|test|man|help|exit|clear|history|sync|kstatus|kinfo|kmod|kmodules|lsmod|kbench|kdiag|kupgrade|khistory|khelp|calc|npstatus|np10|abstatus|abarkus|abacsc|abdka|abevolve|nexus_status|nexus_search|nexus_bridge)\b/i;

const CONVERSATIONAL_GREETING_OR_WORD_RE =
  /^(?:cze[śs][ćc]|hej|heja|hejka|siema|siemanko|witaj|halo|dobry|dzie[ńn]\s+dobry|dobry\s+wiecz[óo]r|dobrej\s+nocy|dobranoc|dzien\s+dobry|hello|hi|hey|yo|sup|ok|okej|super|dzięki|dzieki|dziękuję|dziekuje|prosz[ęe]|prosze|tak|nie|no|hmm+|aha|co\s+tam|co\s+s[łl]ycha[ćc]|jak\s+leci|kim\s+jeste[śs]|jeste[śs]\s+tam|porozmawiajmy|pogadajmy|opowiedz)\b/i;

export function isConversationalConsoleInput(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/root ')) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) return false;
  if (/[|;&><$`=\\]/.test(trimmed)) return false;

  const firstToken = trimmed.split(/\s+/)[0]?.toLowerCase() ?? '';
  if (SHELL_LEADING_COMMAND_RE.test(firstToken)) return false;

  if (CONVERSATIONAL_GREETING_OR_WORD_RE.test(trimmed)) return true;
  if (trimmed.endsWith('?')) return true;
  if (/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(trimmed)) return true;

  const words = trimmed.split(/\s+/);
  if (words.length >= 2) return true;
  return false;
}

export function looksLikeNaturalLanguageDirective(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed) return false;
  if (isConversationalConsoleInput(trimmed)) {
    return true;
  }
  const words = trimmed.split(/\s+/);
  const hasPolishDiacritics = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(trimmed);
  if (hasPolishDiacritics && !trimmed.includes('echo ')) {
    return true;
  }
  if (
    words.length >= 3 &&
    !/[|;&><$`=]/.test(trimmed) &&
    !trimmed.startsWith('/') &&
    !trimmed.startsWith('./')
  ) {
    return true;
  }
  return false;
}

function resolveRequestedCwd(currentCwd: string, workspaceRoot: string): string {
  const fallback = path.resolve(workspaceRoot);
  if (!currentCwd || !currentCwd.trim()) return fallback;
  const candidate = path.resolve(fallback, currentCwd);
  if (candidate !== fallback && !candidate.startsWith(fallback + path.sep)) {
    return fallback;
  }
  try {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      const realFallback = fs.realpathSync(fallback);
      const realCandidate = fs.realpathSync(candidate);
      if (realCandidate === realFallback || realCandidate.startsWith(realFallback + path.sep)) {
        return realCandidate;
      }
    }
  } catch {
    // ignore invalid dir
  }
  return fallback;
}

const CWD_MARKER = '__SHADOW_KERNEL_CWD__=';

export async function executeRealKernelRootCommand(
  rawCommand: string,
  options: {
    workspaceRoot?: string;
    cwd?: string;
    kernelRelease?: string;
    timeoutMs?: number;
  } = {}
): Promise<KernelCommandExecutionResult> {
  const startedAt = Date.now();
  const workspaceRoot = path.resolve(options.workspaceRoot ?? process.cwd());
  const startCwd = resolveRequestedCwd(options.cwd ?? workspaceRoot, workspaceRoot);
  const kernelRelease = options.kernelRelease || `Linux ${os.release()} (${os.arch()})`;
  const trimmed = rawCommand.trim();

  if (!trimmed) {
    return {
      ok: false,
      exitCode: 1,
      cwd: startCwd,
      stdout: '',
      stderr: 'Puste polecenie /root.',
      durationMs: 1,
      kernelRelease,
      commandNotFound: false,
      lines: [{ stream: 'stderr', text: 'Puste polecenie /root.' }],
    };
  }

  const catastrophicReason = isCatastrophicKernelCommand(trimmed);
  if (catastrophicReason) {
    return {
      ok: false,
      exitCode: 126,
      cwd: startCwd,
      stdout: '',
      stderr: catastrophicReason,
      durationMs: 1,
      kernelRelease,
      commandNotFound: false,
      lines: [{ stream: 'stderr', text: catastrophicReason }],
    };
  }

  // Wrap command cleanly so we track real resulting pwd after `cd` without changing stdout
  const wrappedScript = `${trimmed}\n__rc=$?\nprintf '\\n${CWD_MARKER}%s\\n' "$PWD" >&2\nexit $__rc`;

  let stdoutRaw = '';
  let stderrRaw = '';
  let exitCode = 0;

  try {
    const res = await execFileAsync('/bin/bash', ['-c', wrappedScript], {
      cwd: startCwd,
      env: buildSanitizedKernelEnv(startCwd),
      timeout: options.timeoutMs ?? KERNEL_CMD_TIMEOUT_MS,
      maxBuffer: 2 * 1024 * 1024,
      shell: false,
    });
    stdoutRaw = res.stdout ?? '';
    stderrRaw = res.stderr ?? '';
    exitCode = 0;
  } catch (err) {
    const execErr = err as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
      message?: string;
      killed?: boolean;
    };
    stdoutRaw = execErr.stdout ?? '';
    stderrRaw = execErr.stderr ?? (execErr.killed ? 'Przekroczono limit czasu wykonania polecenia.' : execErr.message ?? 'Błąd wykonania polecenia.');
    exitCode = typeof execErr.code === 'number' ? execErr.code : 1;
  }

  let nextCwd = startCwd;
  const stderrLinesRaw = stderrRaw.split('\n');
  const filteredStderrLines: string[] = [];
  for (const line of stderrLinesRaw) {
    if (line.startsWith(CWD_MARKER)) {
      const candidate = line.slice(CWD_MARKER.length).trim();
      if (candidate) {
        nextCwd = resolveRequestedCwd(candidate, workspaceRoot);
      }
    } else {
      filteredStderrLines.push(line);
    }
  }

  const stdoutClean = truncateOutput(redactSecretValues(stdoutRaw.replace(/\r\n/g, '\n').trimEnd()));
  const stderrClean = truncateOutput(
    redactSecretValues(filteredStderrLines.join('\n').replace(/\r\n/g, '\n').trim())
  );

  const lines: Array<{ stream: ConsoleStreamKind; text: string }> = [];
  if (stdoutClean) {
    for (const line of stdoutClean.split('\n')) {
      lines.push({ stream: 'stdout', text: line });
    }
  }
  if (stderrClean) {
    for (const line of stderrClean.split('\n')) {
      lines.push({ stream: 'stderr', text: line });
    }
  }
  if (lines.length === 0) {
    lines.push({
      stream: exitCode === 0 ? 'stdout' : 'stderr',
      text:
        exitCode === 0
          ? `[KERNEL /root] Wykonano "${trimmed}" (exit 0 · cwd: ${nextCwd}).`
          : `[KERNEL /root] Polecenie zakończyło się kodem ${exitCode}.`,
    });
  }

  const commandNotFound =
    exitCode === 127 ||
    /command not found|nie znaleziono polecenia|No such file or directory/i.test(stderrClean);

  return {
    ok: exitCode === 0,
    exitCode,
    cwd: nextCwd,
    stdout: stdoutClean,
    stderr: stderrClean,
    durationMs: Math.max(1, Date.now() - startedAt),
    kernelRelease,
    commandNotFound,
    lines,
  };
}
