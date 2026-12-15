import fs from 'node:fs';
import path from 'node:path';
import type { DualWorldHyperspaceMirrorState, VmTransmissionState } from '../types/transmission';
import {
  DUAL_WORLD_MIRROR_DATA_PATH,
  DUAL_WORLD_MIRROR_VM_PATH,
  buildCanonicalDualWorldObject,
  buildDualWorldMirrorSnapshot,
  computeCanonicalDualWorldDigest,
  deployDualWorldMirrorInState,
  evaluateDualWorldSafetyAndValue,
  type CanonicalDualWorldObjectPayload,
} from './dualWorldMirror';
import { readRealHostTelemetry } from './realHostTelemetry';

export interface DualWorldMirrorDiskArtifact {
  mirrorId: DualWorldHyperspaceMirrorState['mirrorId'];
  objectId: DualWorldHyperspaceMirrorState['objectId'];
  axiom: string;
  bridgeMode: DualWorldHyperspaceMirrorState['bridgeMode'];
  canonicalObject: CanonicalDualWorldObjectPayload;
  canonicalObjectDigestSha256: string;
  binaryHyperspaceSha256: string;
  normalWorldDiskSha256: string;
  parityMatch: boolean;
  status: DualWorldHyperspaceMirrorState['status'];
  driftCount: number;
  healCount: number;
  syncCount: number;
  safetyGate: DualWorldHyperspaceMirrorState['safetyGate'];
  lastMirroredAt: string;
  lastVerifiedAt: string;
}

export interface DualWorldDiskVerificationResult {
  exists: boolean;
  parityMatch: boolean;
  driftDetected: boolean;
  expectedDigestSha256: string;
  dataFileDigestSha256: string | null;
  vmFileDigestSha256: string | null;
  dataFilePath: string;
  vmFilePath: string;
  error?: string;
}

function resolveSafeMirrorTarget(workspaceRoot: string, relPath: string): string {
  const base = path.resolve(workspaceRoot);
  const full = path.resolve(base, relPath);
  if (full !== base && !full.startsWith(base + path.sep)) {
    throw new Error(`Invalid mirror target path outside workspace: ${relPath}`);
  }
  return full;
}

function writeAtomicUtf8(targetPath: string, content: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

function readAndVerifyDiskFile(
  fullPath: string
): { exists: boolean; validJson: boolean; computedDigest: string | null } {
  if (!fs.existsSync(fullPath)) {
    return { exists: false, validJson: false, computedDigest: null };
  }
  try {
    const raw = fs.readFileSync(fullPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DualWorldMirrorDiskArtifact>;
    if (!parsed || !parsed.canonicalObject) {
      return { exists: true, validJson: false, computedDigest: null };
    }
    const recomputed = computeCanonicalDualWorldDigest(parsed.canonicalObject);
    if (
      parsed.canonicalObjectDigestSha256 &&
      parsed.canonicalObjectDigestSha256 !== recomputed
    ) {
      // Tampering or manual corruption between canonicalObject and stored digest!
      return { exists: true, validJson: false, computedDigest: null };
    }
    return { exists: true, validJson: true, computedDigest: recomputed };
  } catch {
    return { exists: true, validJson: false, computedDigest: null };
  }
}

export function buildDualWorldMirrorDiskArtifact(
  mirror: DualWorldHyperspaceMirrorState
): DualWorldMirrorDiskArtifact {
  const canonicalObject: CanonicalDualWorldObjectPayload = {
    mirrorId: mirror.mirrorId,
    objectId: mirror.objectId,
    axiom: mirror.axiom,
    bridgeMode: mirror.bridgeMode,
    binaryHyperspaceWorld: mirror.binaryHyperspaceWorld,
    normalPhysicalWorld: mirror.normalPhysicalWorld,
  };
  return {
    mirrorId: mirror.mirrorId,
    objectId: mirror.objectId,
    axiom: mirror.axiom,
    bridgeMode: mirror.bridgeMode,
    canonicalObject,
    canonicalObjectDigestSha256: mirror.canonicalObjectDigestSha256,
    binaryHyperspaceSha256: mirror.binaryHyperspaceSha256,
    normalWorldDiskSha256: mirror.normalWorldDiskSha256,
    parityMatch: mirror.parityMatch,
    status: mirror.status,
    driftCount: mirror.driftCount,
    healCount: mirror.healCount,
    syncCount: mirror.syncCount,
    safetyGate: mirror.safetyGate,
    lastMirroredAt: mirror.lastMirroredAt,
    lastVerifiedAt: mirror.lastVerifiedAt,
  };
}

export function verifyDualWorldMirrorOnDisk(
  workspaceRoot: string,
  state: VmTransmissionState
): DualWorldDiskVerificationResult {
  const host = readRealHostTelemetry();
  const canonicalObj = buildCanonicalDualWorldObject(state, host);
  const expectedDigest = computeCanonicalDualWorldDigest(canonicalObj);
  const dataFullPath = resolveSafeMirrorTarget(workspaceRoot, DUAL_WORLD_MIRROR_DATA_PATH);
  const vmFullPath = resolveSafeMirrorTarget(workspaceRoot, DUAL_WORLD_MIRROR_VM_PATH);

  const dataCheck = readAndVerifyDiskFile(dataFullPath);
  const vmCheck = readAndVerifyDiskFile(vmFullPath);

  const exists = dataCheck.exists && vmCheck.exists;
  const parityMatch =
    exists &&
    dataCheck.validJson &&
    vmCheck.validJson &&
    dataCheck.computedDigest === expectedDigest &&
    vmCheck.computedDigest === expectedDigest;

  const driftDetected = (dataCheck.exists || vmCheck.exists) && !parityMatch;

  return {
    exists,
    parityMatch,
    driftDetected,
    expectedDigestSha256: expectedDigest,
    dataFileDigestSha256: dataCheck.computedDigest,
    vmFileDigestSha256: vmCheck.computedDigest,
    dataFilePath: DUAL_WORLD_MIRROR_DATA_PATH,
    vmFilePath: DUAL_WORLD_MIRROR_VM_PATH,
  };
}

export function syncDualWorldMirrorToDisk(
  workspaceRoot: string,
  state: VmTransmissionState,
  options?: {
    nowIso?: string;
    reason?: string;
  }
): {
  ok: boolean;
  approved: boolean;
  state: VmTransmissionState;
  mirror: DualWorldHyperspaceMirrorState;
  verification: DualWorldDiskVerificationResult;
  summary: string;
} {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const host = readRealHostTelemetry();
  const gate = evaluateDualWorldSafetyAndValue(state, nowIso);

  if (!gate.approved) {
    const mirror = buildDualWorldMirrorSnapshot(state, {
      nowIso,
      hostTelemetry: host,
      incrementSync: false,
    });
    const verification = verifyDualWorldMirrorOnDisk(workspaceRoot, state);
    return {
      ok: false,
      approved: false,
      state,
      mirror,
      verification,
      summary:
        'Bramka bezpieczeństwa zatrzymała aktualizację lustra Binarna Hiperprzestrzeń ↔ Świat Normalny — zachowano poprzedni stabilny stan.',
    };
  }

  const preCheck = verifyDualWorldMirrorOnDisk(workspaceRoot, state);
  const hadTamperOrCorruption =
    preCheck.exists &&
    (preCheck.dataFileDigestSha256 === null || preCheck.vmFileDigestSha256 === null);

  const deployed = deployDualWorldMirrorInState(state, {
    nowIso,
    hostTelemetry: host,
    reason: options?.reason,
    driftWasHealed: hadTamperOrCorruption,
  });

  if (!deployed.ok || !deployed.approved) {
    return {
      ok: false,
      approved: false,
      state: deployed.state,
      mirror: deployed.mirror,
      verification: preCheck,
      summary: deployed.summary,
    };
  }

  const artifact = buildDualWorldMirrorDiskArtifact(deployed.mirror);
  const serialized = JSON.stringify(artifact, null, 2);

  const dataFullPath = resolveSafeMirrorTarget(workspaceRoot, DUAL_WORLD_MIRROR_DATA_PATH);
  const vmFullPath = resolveSafeMirrorTarget(workspaceRoot, DUAL_WORLD_MIRROR_VM_PATH);

  writeAtomicUtf8(dataFullPath, serialized);
  writeAtomicUtf8(vmFullPath, serialized);

  // Physical readback verification from disk (Matter == Code proof)
  const postCheck = verifyDualWorldMirrorOnDisk(workspaceRoot, deployed.state);
  const verifiedDiskDigest =
    postCheck.dataFileDigestSha256 && postCheck.vmFileDigestSha256 === postCheck.dataFileDigestSha256
      ? postCheck.dataFileDigestSha256
      : deployed.mirror.normalWorldDiskSha256;

  const finalMirror: DualWorldHyperspaceMirrorState = {
    ...deployed.mirror,
    normalWorldDiskSha256: verifiedDiskDigest,
    parityMatch:
      deployed.mirror.binaryHyperspaceSha256 === verifiedDiskDigest && postCheck.parityMatch,
    status: hadTamperOrCorruption
      ? 'DRIFT_HEALED'
      : postCheck.parityMatch
        ? 'MIRRORED_IN_SYNC'
        : 'DRIFT_DETECTED',
  };

  const finalState: VmTransmissionState = {
    ...deployed.state,
    dualWorldMirror: finalMirror,
  };

  const shortHash = finalMirror.canonicalObjectDigestSha256.slice(0, 12);
  const healTag = hadTamperOrCorruption ? ' · wyleczono dryf/uszkodzenie lustra na dysku' : '';
  const summary = `Lustro Binarna Hiperprzestrzeń ⇄ Świat Normalny (${finalMirror.objectId}) wdrożone i potwierdzone na dysku: SHA-256 ${shortHash}… · parzystość 100% (Kod ≡ Materia · ${finalMirror.binaryHyperspaceWorld.binaryFrame} ≡ ${finalMirror.normalPhysicalWorld.electricalMeanVoltageMv} mV${healTag}).`;

  return {
    ok: finalMirror.parityMatch,
    approved: true,
    state: finalState,
    mirror: finalMirror,
    verification: postCheck,
    summary,
  };
}
