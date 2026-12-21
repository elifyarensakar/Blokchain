import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ArrowLeftRight,
} from "lucide-react";
import { api } from "../api/client";
import type { Block, MerkleProof as MerkleProofType } from "../api/types";

interface MerkleProofProps {
  nodeUrl: string;
}

interface ProofStep {
  position: string;
  hash: string;
}

type HashMode = "hex-single" | "hex-double" | "bytes-single" | "bytes-double";

const HASH_MODE_LABELS: Record<HashMode, string> = {
  "hex-single": "SHA-256(utf8(sol + sağ))",
  "hex-double": "Double SHA-256(utf8(sol + sağ))",
  "bytes-single": "SHA-256(bytes(sol) || bytes(sağ))",
  "bytes-double": "Double SHA-256(bytes(sol) || bytes(sağ))",
};

const shortHash = (val: string, len = 10) =>
  val.length > len ? `${val.slice(0, len)}…` : val;

const flipOneChar = (val: string): string => {
  if (!val) return "a";
  const last = val[val.length - 1];
  const replacement = last.toLowerCase() === "a" ? "b" : "a";
  return val.slice(0, -1) + replacement;
};

const toHex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const hexToBytes = (hex: string): Uint8Array | null => {
  const clean = hex.trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
};

async function hashPair(
  left: string,
  right: string,
  mode: HashMode
): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const subtle = globalThis.crypto.subtle;

  if (mode === "hex-single" || mode === "hex-double") {
    const input = new TextEncoder().encode(left + right);
    const first = await subtle.digest("SHA-256", input);
    if (mode === "hex-single") return toHex(first);
    const second = await subtle.digest("SHA-256", first);
    return toHex(second);
  }

  const lb = hexToBytes(left);
  const rb = hexToBytes(right);
  if (!lb || !rb) return null;
  const merged = new Uint8Array(lb.length + rb.length);
  merged.set(lb, 0);
  merged.set(rb, lb.length);
  const first = await subtle.digest("SHA-256", merged);
  if (mode === "bytes-single") return toHex(first);
  const second = await subtle.digest("SHA-256", first);
  return toHex(second);
}

async function computeChain(
  leafTxid: string,
  steps: ProofStep[],
  mode: HashMode
): Promise<{ hashes: string[]; failedAt: number | null }> {
  const hashes: string[] = [leafTxid.trim()];
  let current = leafTxid.trim();
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const isLeft = step.position.toLowerCase() === "left";
    const left = isLeft ? step.hash.trim() : current;
    const right = isLeft ? current : step.hash.trim();
    const next = await hashPair(left, right, mode);
    if (!next) return { hashes, failedAt: i };
    hashes.push(next);
    current = next;
  }
  return { hashes, failedAt: null };
}

async function detectHashMode(
  leafTxid: string,
  steps: ProofStep[],
  expectedRoot: string
): Promise<HashMode | null> {
  if (!globalThis.crypto?.subtle || steps.length === 0) return null;
  const modes: HashMode[] = [
    "hex-single",
    "bytes-single",
    "bytes-double",
    "hex-double",
  ];
  const target = expectedRoot.trim().toLowerCase();
  for (const mode of modes) {
    const { hashes, failedAt } = await computeChain(leafTxid, steps, mode);
    if (
      failedAt === null &&
      hashes[hashes.length - 1].toLowerCase() === target
    ) {
      return mode;
    }
  }
  return null;
}

async function buildFullLevels(
  txids: string[],
  mode: HashMode
): Promise<string[][] | null> {
  if (txids.length === 0 || !globalThis.crypto?.subtle) return null;
  const levels: string[][] = [txids.map((t) => t.trim())];
  let current = levels[0];
  while (current.length > 1) {
    const nextLevel: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = i + 1 < current.length ? current[i + 1] : current[i];
      const merged = await hashPair(left, right, mode);
      if (!merged) return null;
      nextLevel.push(merged);
    }
    levels.push(nextLevel);
    current = nextLevel;
  }
  return levels;
}

const extractBlocks = (data: unknown): Block[] => {
  if (Array.isArray(data)) return data as Block[];
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const list = obj.chain ?? obj.blocks;
    if (Array.isArray(list)) return list as Block[];
  }
  return [];
};

const isCoinbaseTx = (tx: unknown): boolean => {
  if (!tx || typeof tx !== "object") return false;
  const inputs = (tx as Record<string, unknown>).inputs;
  if (!Array.isArray(inputs) || inputs.length === 0) return true;
  const first = inputs[0] as Record<string, unknown>;
  return !first?.txid || /^0+$/.test(String(first.txid));
};

export function MerkleProof({ nodeUrl }: MerkleProofProps) {
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState(false);

  const [txidInput, setTxidInput] = useState("");
  const [origTxid, setOrigTxid] = useState("");
  const [origProof, setOrigProof] = useState<MerkleProofType | null>(null);

  const [editedTxid, setEditedTxid] = useState("");
  const [editedRoot, setEditedRoot] = useState("");
  const [editedSteps, setEditedSteps] = useState<ProofStep[]>([]);

  const [hashMode, setHashMode] = useState<HashMode | null>(null);
  const [liveHashes, setLiveHashes] = useState<string[] | null>(null);
  const [fullLevels, setFullLevels] = useState<string[][] | null>(null);
  const [matchedBlock, setMatchedBlock] = useState<{
    height: number;
    txIndex: number;
  } | null>(null);

  const [verifyResult, setVerifyResult] = useState<boolean | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const loadBlocks = async () => {
    setLoadingBlocks(true);
    try {
      const chainRes = await api.getChain(nodeUrl);
      setBlocks(extractBlocks(chainRes));
    } catch {
      setBlocks([]);
    } finally {
      setLoadingBlocks(false);
    }
  };

  useEffect(() => {
    setOrigProof(null);
    setVerifyResult(null);
    setHashMode(null);
    setFullLevels(null);
    setMatchedBlock(null);
    setError(null);
    loadBlocks();
  }, [nodeUrl]);

  const txOptions = useMemo(() => {
    const options: {
      txid: string;
      blockHeight: number;
      txCount: number;
      index: number;
      coinbase: boolean;
    }[] = [];
    for (let i = blocks.length - 1; i >= 0; i--) {
      const blk = blocks[i];
      const txs = Array.isArray(blk.txs) ? blk.txs : [];
      txs.forEach((tx, idx) => {
        const id = (tx as unknown as { txid?: string }).txid;
        if (id) {
          options.push({
            txid: id,
            blockHeight: blk.height,
            txCount: txs.length,
            index: idx,
            coinbase: isCoinbaseTx(tx),
          });
        }
      });
    }
    return options;
  }, [blocks]);

  const fetchProofForTx = async (targetTxid: string) => {
    const clean = targetTxid.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    setVerifyResult(null);
    setLiveHashes(null);
    setFullLevels(null);
    setHashMode(null);
    setMatchedBlock(null);

    try {
      const data = await api.getProof(clean, nodeUrl);
      const rawSteps: ProofStep[] = (data.proof ?? []).map((s) => ({
        position: String(s.position),
        hash: String(s.hash),
      }));

      setOrigProof(data);
      setOrigTxid(clean);
      setEditedTxid(clean);
      setEditedRoot(data.merkle_root);
      setEditedSteps(rawSteps);

      // İçeren bloğu bul (varsa tam ağacı çizmek için)
      let foundBlk: Block | null = null;
      let foundIdx = -1;
      for (const blk of blocks) {
        const txs = Array.isArray(blk.txs) ? blk.txs : [];
        const idx = txs.findIndex(
          (tx) => (tx as unknown as { txid?: string }).txid === clean
        );
        if (idx !== -1) {
          foundBlk = blk;
          foundIdx = idx;
          setMatchedBlock({ height: blk.height, txIndex: idx });
          break;
        }
      }

      const detected = await detectHashMode(clean, rawSteps, data.merkle_root);
      setHashMode(detected);

      if (detected && foundBlk && Array.isArray(foundBlk.txs)) {
        const txids = foundBlk.txs
          .map((tx) => (tx as unknown as { txid?: string }).txid ?? "")
          .filter(Boolean);
        const levels = await buildFullLevels(txids, detected);
        if (
          levels &&
          levels[levels.length - 1][0].toLowerCase() ===
            foundBlk.merkle_root.toLowerCase() &&
          foundIdx >= 0
        ) {
          setFullLevels(levels);
        }
      }
    } catch (err) {
      setOrigProof(null);
      setError(err instanceof Error ? err.message : "Kanıt alınamadı");
    } finally {
      setLoading(false);
    }
  };

  // Kullanıcı hash/yön/kök değiştirdiğinde canlı ara-hash yolunu yeniden hesapla
  useEffect(() => {
    if (!origProof || !hashMode) {
      setLiveHashes(null);
      return;
    }
    let cancelled = false;
    computeChain(editedTxid, editedSteps, hashMode).then(({ hashes, failedAt }) => {
      if (cancelled) return;
      if (failedAt !== null) {
        setLiveHashes(hashes);
      } else {
        setLiveHashes(hashes);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [origProof, hashMode, editedTxid, editedSteps]);

  const txidChanged = origProof !== null && editedTxid.trim() !== origTxid.trim();
  const rootChanged =
    origProof !== null && editedRoot.trim() !== origProof.merkle_root.trim();
  const anyStepChanged =
    origProof !== null &&
    editedSteps.some(
      (s, i) =>
        s.hash.trim() !== origProof.proof[i]?.hash?.trim() ||
        s.position.toLowerCase() !== origProof.proof[i]?.position?.toLowerCase()
    );
  const isDirty = txidChanged || rootChanged || anyStepChanged;

  const computedRoot =
    liveHashes && liveHashes.length === editedSteps.length + 1
      ? liveHashes[liveHashes.length - 1]
      : null;
  const liveMatch =
    computedRoot !== null
      ? computedRoot.toLowerCase() === editedRoot.trim().toLowerCase()
      : null;

  const buildPayload = (): MerkleProofType => {
    return {
      ...(origProof as MerkleProofType),
      txid: editedTxid.trim(),
      merkle_root: editedRoot.trim(),
      proof: editedSteps.map((s) => ({
        position: s.position,
        hash: s.hash.trim(),
      })),
    } as MerkleProofType;
  };

  const handleVerify = async () => {
    if (!origProof) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await api.verifyProof(buildPayload(), nodeUrl);
      setVerifyResult(res.valid);
    } catch (err) {
      setVerifyResult(false);
      setError(err instanceof Error ? err.message : "Doğrulama hatası");
    } finally {
      setVerifying(false);
    }
  };

  const handleRestore = () => {
    if (!origProof) return;
    setEditedTxid(origTxid);
    setEditedRoot(origProof.merkle_root);
    setEditedSteps(
      origProof.proof.map((s) => ({
        position: String(s.position),
        hash: String(s.hash),
      }))
    );
    setVerifyResult(null);
    setError(null);
  };

  const toggleStepPosition = (index: number) => {
    setVerifyResult(null);
    setEditedSteps((prev) =>
      prev.map((s, i) => {
        if (i !== index) return s;
        const isUpper = s.position === s.position.toUpperCase();
        const nextLower = s.position.toLowerCase() === "left" ? "right" : "left";
        return {
          ...s,
          position: isUpper ? nextLower.toUpperCase() : nextLower,
        };
      })
    );
  };

  const updateStepHash = (index: number, nextHash: string) => {
    setVerifyResult(null);
    setEditedSteps((prev) =>
      prev.map((s, i) => (i === index ? { ...s, hash: nextHash } : s))
    );
  };

  // Görsel durum rengi: backend sonucu varsa öncelikli, yoksa canlı hesap
  const pathStatus: "valid" | "invalid" | "neutral" =
    verifyResult === true
      ? "valid"
      : verifyResult === false
        ? "invalid"
        : liveMatch === true
          ? "valid"
          : liveMatch === false
            ? "invalid"
            : "neutral";

  return (
    <div className="space-y-6">
      {/* İşlem Seçimi */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          fetchProofForTx(txidInput);
        }}
        className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium text-slate-400">
            Onaylanmış İşlem Seç veya TXID Yapıştır
          </label>
          <button
            type="button"
            onClick={loadBlocks}
            disabled={loadingBlocks}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
          >
            <RefreshCw
              className={`h-3 w-3 ${loadingBlocks ? "animate-spin" : ""}`}
            />
            Blokları Yenile
          </button>
        </div>

        {txOptions.length > 0 && (
          <select
            value={txOptions.some((o) => o.txid === txidInput) ? txidInput : ""}
            onChange={(e) => {
              const selected = e.target.value;
              if (!selected) return;
              setTxidInput(selected);
              fetchProofForTx(selected);
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            <option value="">Zincirden bir işlem seç ({txOptions.length} işlem)...</option>
            {txOptions.map((opt) => (
              <option key={`${opt.blockHeight}-${opt.index}-${opt.txid}`} value={opt.txid}>
                Blok #{opt.blockHeight} ({opt.txCount} tx) •{" "}
                {opt.coinbase ? "COINBASE" : "Transfer"} #{opt.index} •{" "}
                {shortHash(opt.txid, 18)}
              </option>
            ))}
          </select>
        )}

        <div className="flex flex-col gap-2 md:flex-row">
          <input
            type="text"
            value={txidInput}
            onChange={(e) => setTxidInput(e.target.value)}
            placeholder="TXID (Örn: 778834849431...)"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !txidInput.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? "Alınıyor..." : "Kanıt Üret"}
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {origProof && (
        <div className="space-y-6">
          {/* Tam Merkle Ağacı Görselleştirmesi (blok bulundu ve hash kuralı doğrulandıysa) */}
          {fullLevels && matchedBlock && (
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-slate-100">
                  Blok #{matchedBlock.height} Merkle Ağacı (Işıklı Doğrulama Yolu)
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                    Aktif Yol
                  </span>
                  <span className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300">
                    SPV&apos;ye Gönderilen Komşu
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-400">
                    İndirilmeyen Düğümler
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto py-2">
                <div className="flex min-w-max flex-col items-center gap-4">
                  {[...fullLevels].reverse().map((level, revIdx) => {
                    const levelIdx = fullLevels.length - 1 - revIdx;
                    const activeIdx = Math.floor(
                      matchedBlock.txIndex / Math.pow(2, levelIdx)
                    );
                    const isTop = levelIdx === fullLevels.length - 1;
                    const siblingIdx = isTop
                      ? -1
                      : activeIdx % 2 === 0
                        ? Math.min(activeIdx + 1, level.length - 1)
                        : activeIdx - 1;

                    return (
                      <div key={levelIdx} className="flex flex-col items-center gap-2">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                          {isTop
                            ? "Merkle Root (Blok Başlığı)"
                            : levelIdx === 0
                              ? "Yapraklar (İşlem TXID'leri)"
                              : `Seviye ${levelIdx}`}
                        </div>
                        <div className="flex items-center gap-3">
                          {level.map((nodeHash, idx) => {
                            const isActive = idx === activeIdx;
                            const isSibling =
                              !isTop && idx === siblingIdx && idx !== activeIdx;
                            const displayHash =
                              isTop && isDirty
                                ? editedRoot.trim()
                                : isActive &&
                                    liveHashes &&
                                    liveHashes[levelIdx]
                                  ? liveHashes[levelIdx]
                                  : nodeHash;

                            const colorCls = isActive
                              ? pathStatus === "invalid"
                                ? "border-red-500 bg-red-500/20 text-red-200 shadow-lg shadow-red-500/20"
                                : "border-emerald-400 bg-emerald-500/20 text-emerald-200 shadow-lg shadow-emerald-500/20"
                              : isSibling
                                ? "border-amber-400/80 bg-amber-500/15 text-amber-200"
                                : "border-slate-800 bg-slate-950/60 text-slate-500 opacity-60";

                            return (
                              <div
                                key={`${levelIdx}-${idx}`}
                                className={`rounded-lg border px-3 py-2 font-mono text-xs transition ${colorCls}`}
                              >
                                <div className="mb-0.5 text-[9px] font-sans font-semibold uppercase opacity-80">
                                  {isTop
                                    ? "ROOT"
                                    : levelIdx === 0
                                      ? isActive
                                        ? "SEÇİLİ TX"
                                        : isSibling
                                          ? `KOMŞU TX #${idx}`
                                          : `TX #${idx}`
                                      : isActive
                                        ? "HESAPLANAN"
                                        : isSibling
                                          ? "KOMŞU"
                                          : `H${levelIdx}.${idx}`}
                                </div>
                                {shortHash(displayHash, 14)}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {hashMode && (
                <div className="text-[11px] text-slate-400">
                  Tespit edilen birleştirme kuralı:{" "}
                  <code className="text-indigo-300">{HASH_MODE_LABELS[hashMode]}</code>
                  {isDirty && (
                    <span className="ml-2 text-amber-300">
                      (Değişiklik yapıldı — doğrulamak için aşağıdaki butona bas.)
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Etkileşimli Düzenleme & Doğrulama Paneli */}
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-100">
                Etkileşimli SPV Kanıt Doğrulayıcı (Her Alanı Elle Bozabilirsin)
              </div>
              {isDirty && (
                <button
                  type="button"
                  onClick={handleRestore}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Orijinale Dön
                </button>
              )}
            </div>

            {!hashMode && editedSteps.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Tarayıcı içi ara-hash önizlemesi devre dışı (<code>crypto.subtle</code>{" "}
                erişimi yok veya özel bir hash kuralı kullanılmış). Nihai doğrulama
                doğrudan backend <code>/verify-proof</code> ile yapılır.
              </div>
            )}

            {/* 1. Merkle Root */}
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs text-slate-400">
                  Beklenen Merkle Kökü (Root){" "}
                  {rootChanged && (
                    <span className="ml-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">
                      Elle değiştirildi
                    </span>
                  )}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setVerifyResult(null);
                    setEditedRoot((r) => flipOneChar(r.trim()));
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-red-300 hover:text-red-200"
                >
                  <AlertTriangle className="h-3 w-3" />
                  Son Karakteri Değiştir
                </button>
              </div>
              <input
                type="text"
                value={editedRoot}
                onChange={(e) => {
                  setVerifyResult(null);
                  setEditedRoot(e.target.value);
                }}
                className={`w-full rounded-lg border bg-slate-950 px-3 py-2 font-mono text-xs focus:outline-none ${
                  rootChanged
                    ? "border-red-500/70 text-red-200"
                    : "border-slate-700 text-indigo-300 focus:border-indigo-500"
                }`}
              />
            </div>

            {/* 2. Yaprak TXID */}
            <div className="space-y-1">
              <label className="text-xs text-slate-400">
                Doğrulanan İşlem TXID (Yaprak){" "}
                {txidChanged && (
                  <span className="ml-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-300">
                    Elle değiştirildi
                  </span>
                )}
              </label>
              <input
                type="text"
                value={editedTxid}
                onChange={(e) => {
                  setVerifyResult(null);
                  setEditedTxid(e.target.value);
                }}
                className={`w-full rounded-lg border bg-slate-950 px-3 py-2 font-mono text-xs focus:outline-none ${
                  txidChanged
                    ? "border-red-500/70 text-red-200"
                    : "border-slate-700 text-emerald-300 focus:border-emerald-500"
                }`}
              />
            </div>

            {/* 3. Kanıt Adımları */}
            <div className="space-y-2">
              <div className="text-xs text-slate-400">
                Kanıt Adımları ({editedSteps.length} komşu hash) — yönü ters çevirebilir
                veya hash&apos;i değiştirebilirsin
              </div>
              {editedSteps.length === 0 ? (
                <div className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-500">
                  Blokta tek işlem var; TXID doğrudan Merkle köküdür.
                </div>
              ) : (
                <div className="space-y-3">
                  {editedSteps.map((step, i) => {
                    const origStep = origProof.proof[i];
                    const stepHashChanged =
                      origStep && step.hash.trim() !== origStep.hash.trim();
                    const stepPosChanged =
                      origStep &&
                      step.position.toLowerCase() !==
                        origStep.position.toLowerCase();
                    const parentHash = liveHashes ? liveHashes[i + 1] : null;
                    const leftInput =
                      step.position.toLowerCase() === "left"
                        ? step.hash.trim()
                        : liveHashes?.[i] ?? editedTxid.trim();
                    const rightInput =
                      step.position.toLowerCase() === "left"
                        ? liveHashes?.[i] ?? editedTxid.trim()
                        : step.hash.trim();

                    return (
                      <div
                        key={i}
                        className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3"
                      >
                        <div className="flex flex-col gap-2 md:flex-row md:items-center">
                          <button
                            type="button"
                            onClick={() => toggleStepPosition(i)}
                            title="LEFT / RIGHT yönünü değiştir"
                            className={`inline-flex shrink-0 items-center justify-center gap-1 rounded px-2.5 py-1.5 font-mono text-xs font-semibold uppercase transition ${
                              stepPosChanged
                                ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/50"
                                : "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                            }`}
                          >
                            <ArrowLeftRight className="h-3 w-3" />
                            {step.position}
                          </button>
                          <input
                            type="text"
                            value={step.hash}
                            onChange={(e) => updateStepHash(i, e.target.value)}
                            className={`flex-1 rounded border bg-slate-900 px-2.5 py-1.5 font-mono text-xs focus:outline-none ${
                              stepHashChanged
                                ? "border-red-500/70 text-red-200"
                                : "border-slate-700 text-slate-200 focus:border-amber-500"
                            }`}
                          />
                        </div>

                        {parentHash && (
                          <div className="rounded bg-slate-900/70 px-2.5 py-1.5 font-mono text-[10px] text-slate-400 break-all">
                            SHA-256(
                            <span
                              className={
                                step.position.toLowerCase() === "left"
                                  ? "text-amber-300"
                                  : "text-emerald-300"
                              }
                            >
                              {shortHash(leftInput, 10)}
                            </span>
                            {" + "}
                            <span
                              className={
                                step.position.toLowerCase() === "left"
                                  ? "text-emerald-300"
                                  : "text-amber-300"
                              }
                            >
                              {shortHash(rightInput, 10)}
                            </span>
                            ) ={" "}
                            <span
                              className={
                                i === editedSteps.length - 1
                                  ? liveMatch
                                    ? "font-semibold text-emerald-300"
                                    : "font-semibold text-red-300"
                                  : "text-indigo-300"
                              }
                            >
                              {parentHash}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {computedRoot && (
              <div
                className={`rounded-lg border px-3 py-2 font-mono text-[11px] break-all ${
                  liveMatch
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-red-500/30 bg-red-500/10 text-red-200"
                }`}
              >
                <div>
                  <span className="text-slate-400">Hesaplanan kök: </span>
                  {computedRoot}
                </div>
                <div>
                  <span className="text-slate-400">Beklenen kök:   </span>
                  {editedRoot.trim()}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleVerify}
                disabled={verifying}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {verifying ? "Doğrulanıyor..." : "Kanıtı Doğrula (Backend)"}
              </button>
              <button
                type="button"
                onClick={() => setShowRaw((p) => !p)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-700"
              >
                {showRaw ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" /> JSON Gizle
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" /> /verify-proof JSON&apos;u Gör
                  </>
                )}
              </button>
            </div>

            {showRaw && (
              <pre className="max-h-56 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[10px] text-slate-300">
                {JSON.stringify(buildPayload(), null, 2)}
              </pre>
            )}

            {verifyResult !== null && (
              <div
                className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-semibold ${
                  verifyResult
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-red-500/40 bg-red-500/10 text-red-300"
                }`}
              >
                {verifyResult ? (
                  <>
                    <CheckCircle2 className="h-5 w-5 shrink-0" />
                    GEÇERLİ: Backend doğrulaması başarılı; işlem bu kökle eşleşiyor.
                  </>
                ) : (
                  <>
                    <XCircle className="h-5 w-5 shrink-0" />
                    GEÇERSİZ: Backend kanıtı reddetti; kök, yön veya hash uyuşmuyor!
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}