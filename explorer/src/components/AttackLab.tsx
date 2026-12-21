import { useEffect, useState, type ReactNode } from "react";
import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Lock,
  KeyRound,
} from "lucide-react";
import { api } from "../api/client";
import type { LocalWallet, Transaction, UtxoItem } from "../api/types";

interface AttackLabProps {
  nodeUrl: string;
  wallets: LocalWallet[];
}

interface AttackEvidence {
  label: string;
  value: string;
  highlight?: "neutral" | "bad" | "good";
}

interface AttackResult {
  blocked: boolean;
  rawMessage: string;
  explanation: string | null;
  hitMempoolLock: boolean;
  evidence: AttackEvidence[];
  payloadPreview: string;
}

class AttackBlockedError extends Error {
  evidence: AttackEvidence[];
  payloadPreview: string;

  constructor(
    message: string,
    evidence: AttackEvidence[],
    payloadPreview: string
  ) {
    super(message);
    this.name = "AttackBlockedError";
    this.evidence = evidence;
    this.payloadPreview = payloadPreview;
  }
}

const isNetworkError = (err: unknown): boolean => {
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    const lower = err.message.toLowerCase();
    return (
      lower.includes("failed to fetch") ||
      lower.includes("networkerror") ||
      lower.includes("load failed")
    );
  }
  return false;
};

const extractPendingOutpoints = (txs: Transaction[]): Set<string> => {
  const spent = new Set<string>();
  for (const tx of txs) {
    for (const inp of tx.inputs) {
      spent.add(`${inp.txid}:${inp.vout}`);
    }
  }
  return spent;
};

const explainBackendError = (msg: string): string | null => {
  const lower = msg.toLowerCase();
  if (lower.includes("tek işlemde birden fazla")) {
    return "Aynı UTXO tek bir işlem içinde birden fazla kez girdi olarak kullanılmış.";
  }
  if (lower.includes("mempool")) {
    return "Bu UTXO zaten mempool'da harcanmayı bekliyor. Onaylanmadan ikinci kez harcanamadığı için reddedildi.";
  }
  if (lower.includes("doublespend") || lower.includes("daha önce harcanmış")) {
    return "Bu UTXO daha önce başka bir blokta harcanmış (çifte harcama).";
  }
  if (
    lower.includes("sahibi değil") ||
    lower.includes("owner") ||
    lower.includes("pubkey") ||
    lower.includes("unauthorized") ||
    lower.includes("mismatch")
  ) {
    return "İmzayı atan anahtardan türetilen adres, harcanmak istenen UTXO'nun sahibiyle uyuşmuyor.";
  }
  if (
    lower.includes("invalidsignature") ||
    lower.includes("signature") ||
    lower.includes("imza")
  ) {
    return "ECDSA imza veya txid doğrulaması başarısız oldu. İmzada ya da işlem verisinde değişiklik yapılmış.";
  }
  if (
    lower.includes("yetersiz bakiye") ||
    lower.includes("girdi toplamı") ||
    lower.includes("çıktı toplamından") ||
    lower.includes("exceed") ||
    lower.includes("insufficient")
  ) {
    return "Toplam çıktı tutarı seçilen girdi tutarından büyük. Madencilik ödülü dışında yoktan coin üretilemez.";
  }
  if (lower.includes("unknownutxo") || lower.includes("bulunamadı")) {
    return "Harcanmak istenen UTXO onaylanmış havuzda bulunamadı.";
  }
  if (lower.includes("en az bir çıktı")) {
    return "İşlemde en az bir çıktı (output) bulunmalıdır.";
  }
  return null;
};

const isMempoolLockError = (msg: string): boolean =>
  msg.toLowerCase().includes("mempool");

const shortHash = (val: string, len = 10) =>
  val.length > len ? `${val.slice(0, len)}…` : val;

const flipFirstChar = (hex: string): string => {
  if (!hex) return "a";
  return (hex[0].toLowerCase() === "a" ? "b" : "a") + hex.slice(1);
};

export function AttackLab({ nodeUrl, wallets }: AttackLabProps) {
  const [targetAddr, setTargetAddr] = useState<string>("");
  const [utxos, setUtxos] = useState<UtxoItem[]>([]);
  const [selectedUtxoKey, setSelectedUtxoKey] = useState<string>("");
  const [pendingSpent, setPendingSpent] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, AttackResult>>({});
  const [running, setRunning] = useState<string | null>(null);

  // Manuel deney girdileri (varsayılanlarla hazır gelir, istenirse elle değiştirilir)
  const [preparedSigTx, setPreparedSigTx] = useState<Transaction | null>(null);
  const [tamperSigInput, setTamperSigInput] = useState<string>("");
  const [preparingSig, setPreparingSig] = useState(false);
  const [exceedAmountInput, setExceedAmountInput] = useState<string>("");
  const [attackerPrivKey, setAttackerPrivKey] = useState<string>("");
  const [doubleSpendAmountInput, setDoubleSpendAmountInput] =
    useState<string>("");

  const targetWallet = wallets.find((w) => w.address === targetAddr);
  const otherWallets = wallets.filter((w) => w.address !== targetAddr);
  const otherWallet = otherWallets[0];
  const thirdWallet = otherWallets[1];

  const selectedUtxo = utxos.find(
    (u) => `${u.txid}:${u.vout}` === selectedUtxoKey
  );
  const isSelectedLocked = selectedUtxo
    ? pendingSpent.has(`${selectedUtxo.txid}:${selectedUtxo.vout}`)
    : false;
  const dummyRecipient =
    otherWallet?.address || "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const secondRecipient =
    thirdWallet?.address || "cccccccccccccccccccccccccccccccccccccccc";

  const refreshState = async (addr: string) => {
    setLoading(true);
    setFetchError(null);
    try {
      const [mempoolRes, utxoRes] = await Promise.all([
        api.getMempool(nodeUrl),
        addr
          ? api.getAddressUtxos(addr, nodeUrl)
          : Promise.resolve({
              address: "",
              balance: 0,
              utxos: [] as UtxoItem[],
            }),
      ]);

      const pendingSet = extractPendingOutpoints(mempoolRes.txs);
      const fetchedUtxos = utxoRes.utxos;

      setPendingSpent(pendingSet);
      setUtxos(fetchedUtxos);

      setSelectedUtxoKey((prev) => {
        if (fetchedUtxos.some((u) => `${u.txid}:${u.vout}` === prev)) {
          return prev;
        }
        const firstFree = fetchedUtxos.find(
          (u) => !pendingSet.has(`${u.txid}:${u.vout}`)
        );
        const fallback = firstFree ?? fetchedUtxos[0];
        return fallback ? `${fallback.txid}:${fallback.vout}` : "";
      });
    } catch (err) {
      setFetchError(
        err instanceof Error
          ? `Düğüm/Mempool okunamadı: ${err.message}`
          : "UTXO ve mempool bilgisi alınamadı"
      );
      setPendingSpent(new Set());
      setUtxos([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!targetAddr && wallets.length > 0) {
      setTargetAddr(wallets[0].address);
    }
  }, [wallets, targetAddr]);

  useEffect(() => {
    setResults({});
    setPreparedSigTx(null);
    setTamperSigInput("");
    refreshState(targetAddr);
  }, [targetAddr, nodeUrl]);

  // Seçili UTXO değiştiğinde varsayılan saldırı değerlerini güncelle
  useEffect(() => {
    setPreparedSigTx(null);
    setTamperSigInput("");
    if (selectedUtxo) {
      setExceedAmountInput(String(selectedUtxo.amount + 1000));
      setDoubleSpendAmountInput(
        String(Math.max(1, Math.floor(selectedUtxo.amount / 2)))
      );
    } else {
      setExceedAmountInput("");
      setDoubleSpendAmountInput("");
    }
  }, [selectedUtxoKey, selectedUtxo?.amount]);

  // Hedef cüzdan değiştiğinde 4. kart için varsayılan saldırgan anahtarını doldur
  useEffect(() => {
    setAttackerPrivKey(otherWallet?.private_key ?? "");
  }, [targetAddr, otherWallet?.private_key]);

  const submitMaliciousTx = async (
    tx: Transaction,
    evidence: AttackEvidence[]
  ): Promise<{ evidence: AttackEvidence[]; payloadPreview: string }> => {
    const payloadPreview = JSON.stringify(tx, null, 2);
    try {
      await api.submitTx(tx, nodeUrl);
      return { evidence, payloadPreview };
    } catch (err) {
      if (isNetworkError(err)) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : "İşlem reddedildi";
      throw new AttackBlockedError(msg, evidence, payloadPreview);
    }
  };

  const executeAttack = async (
    id: string,
    runner: () => Promise<{
      evidence: AttackEvidence[];
      payloadPreview: string;
    }>
  ) => {
    setRunning(id);
    setFetchError(null);
    try {
      const ctx = await runner();
      if (id === "tampered_sig") {
        setPreparedSigTx(null);
        setTamperSigInput("");
      }
      setResults((prev) => ({
        ...prev,
        [id]: {
          blocked: false,
          rawMessage: "UYARI: Düğüm bu işlemi GEÇERLİ sayıp kabul etti!",
          explanation:
            "Beklenen ihlal tetiklenmedi (ör. imzayı bozmadın, girdi >= çıktı verdin veya gerçek sahibin anahtarını kullandın).",
          hitMempoolLock: false,
          evidence: ctx.evidence,
          payloadPreview: ctx.payloadPreview,
        },
      }));
    } catch (err) {
      if (err instanceof AttackBlockedError) {
        setResults((prev) => ({
          ...prev,
          [id]: {
            blocked: true,
            rawMessage: err.message,
            explanation: explainBackendError(err.message),
            hitMempoolLock:
              id !== "double_spend" && isMempoolLockError(err.message),
            evidence: err.evidence,
            payloadPreview: err.payloadPreview,
          },
        }));
      } else {
        setFetchError(
          err instanceof Error
            ? `Deney çalıştırılamadı (bağlantı veya girdi hatası): ${err.message}`
            : "Deney çalıştırılamadı"
        );
      }
    } finally {
      setRunning(null);
      await refreshState(targetAddr);
    }
  };

  // Kart 2 yardımcısı: Önce gerçek imzayı üretip kutuya koyar ki kullanıcı elle 1 harf bozabilsin
  const prepareValidSigForTamper = async () => {
    if (!targetWallet || !selectedUtxo) return;
    setPreparingSig(true);
    setFetchError(null);
    try {
      const sendAmount = Math.min(100, selectedUtxo.amount);
      const changeAmount = selectedUtxo.amount - sendAmount;
      const outputs =
        changeAmount > 0
          ? [
              { amount: sendAmount, address: dummyRecipient },
              { amount: changeAmount, address: targetWallet.address },
            ]
          : [{ amount: sendAmount, address: dummyRecipient }];

      const tx = await api.signTx(
        {
          inputs: [{ txid: selectedUtxo.txid, vout: selectedUtxo.vout }],
          outputs,
          private_key: targetWallet.private_key,
        },
        nodeUrl
      );
      setPreparedSigTx(tx);
      setTamperSigInput(tx.inputs[0]?.signature ?? "");
    } catch (err) {
      setFetchError(
        err instanceof Error ? err.message : "Ön imzalama başarısız"
      );
    } finally {
      setPreparingSig(false);
    }
  };

  // 2. Sahte / Bozulmuş İmza
  const attackTamperedSig = () =>
    executeAttack("tampered_sig", async () => {
      if (!targetWallet || !selectedUtxo) {
        throw new Error("Önce UTXO'su olan bir cüzdan seç.");
      }

      let baseTx: Transaction;
      let origSig: string;
      let tamperedSig: string;

      if (preparedSigTx) {
        baseTx = {
          ...preparedSigTx,
          inputs: preparedSigTx.inputs.map((inp) => ({ ...inp })),
        };
        origSig = preparedSigTx.inputs[0]?.signature ?? "";
        tamperedSig = tamperSigInput.trim();
      } else {
        const sendAmount = Math.min(100, selectedUtxo.amount);
        const changeAmount = selectedUtxo.amount - sendAmount;
        const outputs =
          changeAmount > 0
            ? [
                { amount: sendAmount, address: dummyRecipient },
                { amount: changeAmount, address: targetWallet.address },
              ]
            : [{ amount: sendAmount, address: dummyRecipient }];

        baseTx = await api.signTx(
          {
            inputs: [{ txid: selectedUtxo.txid, vout: selectedUtxo.vout }],
            outputs,
            private_key: targetWallet.private_key,
          },
          nodeUrl
        );
        origSig = baseTx.inputs[0]?.signature ?? "";
        tamperedSig = tamperSigInput.trim() || flipFirstChar(origSig);
      }

      baseTx.inputs[0].signature = tamperedSig;

      const evidence: AttackEvidence[] = [
        {
          label: "Orijinal Geçerli İmza (ilk 28 karakter)",
          value: `${origSig.slice(0, 28)}…`,
          highlight: "good",
        },
        {
          label: "Düğüme Gönderilen İmza (ilk 28 karakter)",
          value: tamperedSig ? `${tamperedSig.slice(0, 28)}…` : "(boş imza)",
          highlight: tamperedSig === origSig ? "good" : "bad",
        },
      ];

      return submitMaliciousTx(baseTx, evidence);
    });

  // 3. Havadan Para Basma (Çıktı > Girdi)
  const attackExceedInput = () =>
    executeAttack("exceed_input", async () => {
      if (!targetWallet || !selectedUtxo) {
        throw new Error("Önce UTXO'su olan bir cüzdan seç.");
      }
      const parsedBadAmount = Number.parseInt(exceedAmountInput.trim(), 10);
      if (!Number.isFinite(parsedBadAmount) || parsedBadAmount <= 0) {
        throw new Error("Çıktı tutarı pozitif bir tam sayı olmalıdır.");
      }

      const tx = await api.signTx(
        {
          inputs: [{ txid: selectedUtxo.txid, vout: selectedUtxo.vout }],
          outputs: [{ amount: parsedBadAmount, address: dummyRecipient }],
          private_key: targetWallet.private_key,
        },
        nodeUrl
      );

      const diff = parsedBadAmount - selectedUtxo.amount;
      const evidence: AttackEvidence[] = [
        {
          label: "Toplam Girdi (UTXO)",
          value: `${selectedUtxo.amount} birim`,
          highlight: "good",
        },
        {
          label:
            diff > 0
              ? `İstenen Çıktı (havadan +${diff})`
              : "İstenen Çıktı (girdiyi aşmıyor!)",
          value: `${parsedBadAmount} birim`,
          highlight: diff > 0 ? "bad" : "neutral",
        },
      ];

      return submitMaliciousTx(tx, evidence);
    });

  // 4. Başkasının Parasını Harcama (Yanlış Private Key)
  const attackWrongKey = () =>
    executeAttack("wrong_key", async () => {
      if (!targetWallet || !selectedUtxo) {
        throw new Error("Önce UTXO'su olan bir cüzdan seç.");
      }
      const cleanKey = attackerPrivKey.trim();
      if (!cleanKey) {
        throw new Error(
          "İmzalayacak başka bir cüzdanın gizli anahtarını seç veya yapıştır."
        );
      }

      const matchedAttacker = wallets.find((w) => w.private_key === cleanKey);
      const receiver = matchedAttacker?.address || dummyRecipient;
      const sendAmount = Math.min(100, selectedUtxo.amount);
      const changeAmount = selectedUtxo.amount - sendAmount;
      const outputs =
        changeAmount > 0
          ? [
              { amount: sendAmount, address: receiver },
              { amount: changeAmount, address: receiver },
            ]
          : [{ amount: sendAmount, address: receiver }];

      const tx = await api.signTx(
        {
          inputs: [{ txid: selectedUtxo.txid, vout: selectedUtxo.vout }],
          outputs,
          private_key: cleanKey,
        },
        nodeUrl
      );

      const evidence: AttackEvidence[] = [
        {
          label: `UTXO'nun Gerçek Sahibi (${targetWallet.name})`,
          value: targetWallet.address,
          highlight: "good",
        },
        {
          label: matchedAttacker
            ? `İmzalayan Anahtar (${matchedAttacker.name})`
            : "İmzalayan Anahtar (Manuel Yapıştırıldı)",
          value: matchedAttacker
            ? matchedAttacker.address
            : `pubkey: ${shortHash(tx.inputs[0]?.public_key ?? "", 24)}`,
          highlight:
            matchedAttacker?.address === targetWallet.address ? "good" : "bad",
        },
      ];

      return submitMaliciousTx(tx, evidence);
    });

  // 1. Çifte Harcama (En son çalıştırılması önerilir çünkü tx1'i mempool'a sokar)
  const attackDoubleSpend = () =>
    executeAttack("double_spend", async () => {
      if (!targetWallet || !selectedUtxo) {
        throw new Error("Önce UTXO'su olan bir cüzdan seç.");
      }
      const sendAmount = Number.parseInt(doubleSpendAmountInput.trim(), 10);
      if (
        !Number.isFinite(sendAmount) ||
        sendAmount <= 0 ||
        sendAmount > selectedUtxo.amount
      ) {
        throw new Error(
          `Tutar 1 ile ${selectedUtxo.amount} arasında olmalıdır.`
        );
      }
      const changeAmount = selectedUtxo.amount - sendAmount;
      const outputs1 =
        changeAmount > 0
          ? [
              { amount: sendAmount, address: dummyRecipient },
              { amount: changeAmount, address: targetWallet.address },
            ]
          : [{ amount: sendAmount, address: dummyRecipient }];

      const outputs2 =
        changeAmount > 0
          ? [
              { amount: sendAmount, address: secondRecipient },
              { amount: changeAmount, address: targetWallet.address },
            ]
          : [{ amount: sendAmount, address: secondRecipient }];

      let tx1Status = "Zaten mempool'da kilitliydi (tx1 yeniden gönderilmedi)";
      if (!isSelectedLocked) {
        const tx1 = await api.signTx(
          {
            inputs: [{ txid: selectedUtxo.txid, vout: selectedUtxo.vout }],
            outputs: outputs1,
            private_key: targetWallet.private_key,
          },
          nodeUrl
        );
        const res1 = await api.submitTx(tx1, nodeUrl);
        tx1Status = `Kabul edildi ve mempool'a girdi (txid: ${shortHash(res1.txid, 14)})`;
      }

      const tx2 = await api.signTx(
        {
          inputs: [{ txid: selectedUtxo.txid, vout: selectedUtxo.vout }],
          outputs: outputs2,
          private_key: targetWallet.private_key,
        },
        nodeUrl
      );

      const evidence: AttackEvidence[] = [
        {
          label: "Aynı UTXO Girdisi",
          value: `${shortHash(selectedUtxo.txid, 12)}:${selectedUtxo.vout} (${selectedUtxo.amount} birim)`,
        },
        { label: "1. İşlem (Alıcı A)", value: tx1Status, highlight: "good" },
        {
          label: "2. İşlem (Alıcı B)",
          value: `${sendAmount} → ${shortHash(secondRecipient, 12)}`,
          highlight: "bad",
        },
      ];

      return submitMaliciousTx(tx2, evidence);
    });

  const parsedExceedAmount = Number.parseInt(exceedAmountInput.trim(), 10);
  const exceedTooSmall =
    selectedUtxo !== undefined &&
    Number.isFinite(parsedExceedAmount) &&
    parsedExceedAmount > 0 &&
    parsedExceedAmount <= selectedUtxo.amount;

  const isOwnKeyInCard4 =
    Boolean(targetWallet) &&
    attackerPrivKey.trim() === targetWallet?.private_key;

  const isTamperSigUnchanged =
    preparedSigTx !== null &&
    tamperSigInput.trim() === (preparedSigTx.inputs[0]?.signature ?? "");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-semibold text-red-300">
            Güvenlik & Doğrulama Kuralları
          </span>
          <span className="text-xs text-slate-400">
            Önerilen sıra: <strong>2 → 3 → 4 → 1</strong> (kutuları elle
            değiştirebilir veya varsayılanla gönderebilirsin)
          </span>
        </div>
        <button
          type="button"
          onClick={() => refreshState(targetAddr)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />
          UTXO & Mempool Yenile
        </button>
      </div>

      {fetchError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {fetchError}
        </div>
      )}

      {/* Hedef Cüzdan ve UTXO Seçimi */}
      <div className="grid gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-400">
            1. Saldırı Deneyinde Kullanılacak Cüzdan (UTXO Sahibi)
          </label>
          <select
            value={targetAddr}
            onChange={(e) => setTargetAddr(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-red-500 focus:outline-none"
          >
            <option value="">Cüzdan seç...</option>
            {wallets.map((w) => (
              <option key={w.address} value={w.address}>
                {w.name} ({shortHash(w.address, 10)})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-400">
            2. Kullanılacak UTXO (Banknot)
          </label>
          {utxos.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-amber-300">
              Bu cüzdanda UTXO yok. Önce Madenci sekmesinden blok kazdır.
            </div>
          ) : (
            <select
              value={selectedUtxoKey}
              onChange={(e) => {
                setSelectedUtxoKey(e.target.value);
                setResults({});
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-red-500 focus:outline-none"
            >
              {utxos.map((u) => {
                const key = `${u.txid}:${u.vout}`;
                const locked = pendingSpent.has(key);
                return (
                  <option key={key} value={key}>
                    {shortHash(u.txid, 8)}:{u.vout} • {u.amount} birim{" "}
                    {locked ? "[MEMPOOL'DA KİLİTLİ]" : "[BOŞTA]"}
                  </option>
                );
              })}
            </select>
          )}
        </div>

        {isSelectedLocked && (
          <div className="md:col-span-2 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Seçili UTXO şu an <strong>mempool&apos;da kilitli</strong>. Bu
              durumdayken 3 ve 4. saldırılar asıl kurallarından önce{" "}
              <code>DoubleSpend</code> hatasına takılır. Temiz test için boşta
              olan başka bir UTXO seç veya <strong>Madenci & Bloklar</strong>{" "}
              sekmesinden bir blok kaz.
            </span>
          </div>
        )}
      </div>

      {/* 4 Deney Kartı */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* KART 2: SAHTE / BOZULMUŞ İMZA */}
        <AttackCard
          title="2. Sahte / Bozulmuş İmza (ECDSA)"
          description="Geçerli imzanın tek bir karakterini elinle bozup (veya otomatik bozdurup) ağa gönder."
          disabled={!selectedUtxo || running !== null}
          running={running === "tampered_sig"}
          result={results["tampered_sig"]}
          onRun={attackTamperedSig}
        >
          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={prepareValidSigForTamper}
                disabled={!selectedUtxo || preparingSig || running !== null}
                className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/15 px-2 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-40"
              >
                <KeyRound className="h-3 w-3" />
                {preparingSig ? "İmzalanıyor..." : "Geçerli İmza Üret (Elle Boz)"}
              </button>
              {tamperSigInput && (
                <button
                  type="button"
                  onClick={() =>
                    setTamperSigInput((s) => flipFirstChar(s.trim()))
                  }
                  className="text-[11px] text-red-300 underline hover:text-red-200"
                >
                  İlk Karakteri Değiştir
                </button>
              )}
            </div>
            <input
              type="text"
              value={tamperSigInput}
              onChange={(e) => setTamperSigInput(e.target.value)}
              placeholder="Boş bırakırsan otomatik geçerli imza üretilip 1 harfi bozulur..."
              className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-red-500 focus:outline-none"
            />
            {isTamperSigUnchanged && (
              <p className="text-[11px] text-amber-300">
                Dikkat: Üretilen imzada henüz değişiklik yapmadın. En az 1
                karakter değiştir, yoksa işlem geçerli sayılıp kabul edilir.
              </p>
            )}
          </div>
        </AttackCard>

        {/* KART 3: HAVADAN PARA BASMA */}
        <AttackCard
          title="3. Havadan Para Basma (Çıktı > Girdi)"
          description="Elindeki UTXO tutarından daha yüksek bir çıktı yazıp kendi geçerli anahtarınla imzala."
          disabled={!selectedUtxo || running !== null}
          running={running === "exceed_input"}
          result={results["exceed_input"]}
          onRun={attackExceedInput}
        >
          <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>İstenen Çıktı Tutarı (elle yazabilirsin)</span>
              <span className="font-mono text-emerald-300">
                Girdi: {selectedUtxo?.amount ?? 0}
              </span>
            </div>
            <input
              type="number"
              min={1}
              value={exceedAmountInput}
              onChange={(e) => setExceedAmountInput(e.target.value)}
              placeholder="Örn: 6000"
              className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-red-500 focus:outline-none"
            />
            {exceedTooSmall && (
              <p className="text-[11px] text-amber-300">
                Dikkat: Girdi ({selectedUtxo?.amount}) değerinden büyük bir
                sayı girmezsen bu geçerli bir transfer olur.
              </p>
            )}
          </div>
        </AttackCard>

        {/* KART 4: BAŞKASININ PARASINI HARCAMA */}
        <AttackCard
          title="4. Başkasının Parasını Harcama (Yanlış Sahip)"
          description="Seçili UTXO'yu başka bir cüzdanın gizli anahtarını yapıştırıp imzalamayı dene."
          disabled={
            !selectedUtxo || !attackerPrivKey.trim() || running !== null
          }
          running={running === "wrong_key"}
          result={results["wrong_key"]}
          onRun={attackWrongKey}
        >
          <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[11px] text-slate-400">
                İmzalayacak Gizli Anahtar (Private Key):
              </span>
              <div className="flex flex-wrap gap-1">
                {otherWallets.map((w) => (
                  <button
                    key={w.address}
                    type="button"
                    onClick={() => setAttackerPrivKey(w.private_key)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] transition ${
                      attackerPrivKey.trim() === w.private_key
                        ? "border-red-400 bg-red-500/20 text-red-200"
                        : "border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {w.name}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              value={attackerPrivKey}
              onChange={(e) => setAttackerPrivKey(e.target.value)}
              placeholder="Başka bir cüzdanın gizli anahtarını (hex) buraya yapıştır..."
              className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 focus:border-red-500 focus:outline-none"
            />
            {isOwnKeyInCard4 && (
              <p className="text-[11px] text-amber-300">
                Dikkat: Bu anahtar zaten UTXO&apos;nun gerçek sahibi{" "}
                <strong>{targetWallet?.name}</strong>&apos;e ait. Başkasının
                anahtarını seç veya yapıştır.
              </p>
            )}
          </div>
        </AttackCard>

        {/* KART 1: ÇİFTE HARCAMA */}
        <AttackCard
          title="1. Çifte Harcama (Double Spend) — En Son Dene"
          description="Aynı UTXO'yu önce Alıcı A'ya (mempool'a), sonra hemen Alıcı B'ye harcamaya çalışır."
          disabled={!selectedUtxo || running !== null}
          running={running === "double_spend"}
          result={results["double_spend"]}
          onRun={attackDoubleSpend}
        >
          <div className="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>İki alıcıya da denenmek istenen tutar</span>
              <span className="font-mono text-slate-300">
                Maks: {selectedUtxo?.amount ?? 0}
              </span>
            </div>
            <input
              type="number"
              min={1}
              max={selectedUtxo?.amount}
              value={doubleSpendAmountInput}
              onChange={(e) => setDoubleSpendAmountInput(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-red-500 focus:outline-none"
            />
          </div>
        </AttackCard>
      </div>
    </div>
  );
}

function AttackCard({
  title,
  description,
  disabled,
  running,
  result,
  onRun,
  children,
}: {
  title: string;
  description: string;
  disabled: boolean;
  running: boolean;
  result?: AttackResult;
  onRun: () => void;
  children?: ReactNode;
}) {
  const [showRaw, setShowRaw] = useState(false);

  return (
    <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="space-y-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold text-slate-100">
            <ShieldAlert className="h-4 w-4 text-red-400" />
            <span>{title}</span>
          </div>
          <p className="text-xs text-slate-400">{description}</p>
        </div>
        {children}
      </div>

      <div className="space-y-3">
        <button
          type="button"
          onClick={onRun}
          disabled={disabled}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-500/25 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          {running ? "Deneniyor..." : "Saldırıyı Gönder"}
        </button>

        {result && (
          <div
            className={`space-y-2.5 rounded-lg border p-3 text-xs ${
              result.hitMempoolLock
                ? "border-amber-500/40 bg-amber-500/10 text-amber-100"
                : result.blocked
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
                  : "border-red-500/40 bg-red-500/10 text-red-200"
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              {result.hitMempoolLock
                ? "MEMPOOL KİLİDİNE TAKILDI (Asıl kuralı görmek için boşta UTXO seç)"
                : result.blocked
                  ? "SALDIRI ENGELLENDİ (Düğüm Reddetti)"
                  : "GÜVENLİK AÇIĞI / GEÇERLİ İŞLEM!"}
            </div>

            {result.explanation && (
              <p className="text-[11px] leading-relaxed opacity-95">
                {result.explanation}
              </p>
            )}

            <div className="rounded bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px] break-all">
              <span className="text-slate-400">Backend yanıtı: </span>
              {result.rawMessage}
            </div>

            {result.evidence.length > 0 && (
              <div className="space-y-1 border-t border-white/10 pt-2">
                {result.evidence.map((ev, i) => (
                  <div key={i} className="space-y-0.5 text-[11px]">
                    <div className="text-slate-400">{ev.label}:</div>
                    <div
                      className={`break-all font-mono ${
                        ev.highlight === "bad"
                          ? "text-red-300"
                          : ev.highlight === "good"
                            ? "text-emerald-300"
                            : "text-slate-200"
                      }`}
                    >
                      {ev.value}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {result.payloadPreview && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowRaw((p) => !p)}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-300 underline hover:text-white"
                >
                  {showRaw ? (
                    <>
                      <ChevronUp className="h-3 w-3" /> Gönderilen JSON&apos;u
                      gizle
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3 w-3" /> Gönderilen ham
                      JSON&apos;u gör
                    </>
                  )}
                </button>
                {showRaw && (
                  <pre className="mt-1.5 max-h-48 overflow-auto rounded bg-slate-950 p-2 font-mono text-[10px] text-slate-300">
                    {result.payloadPreview}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}