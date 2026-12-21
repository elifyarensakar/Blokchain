import { useEffect, useState } from "react";
import {
  Wallet,
  Plus,
  Send,
  Copy,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
  ArrowRight,
  Trash2,
  Lock,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Clock,
} from "lucide-react";
import { api } from "../api/client";
import type { LocalWallet, Transaction, UtxoItem } from "../api/types";

interface WalletsTransferProps {
  nodeUrl: string;
  wallets: LocalWallet[];
  onAddWallet: (wallet: LocalWallet) => void;
  onRemoveWallet: (address: string) => void;
  onGoToMiner: () => void;
}

interface PendingTx {
  txid?: string;
  inputs?: Array<{ txid?: string; vout?: number }>;
  outputs?: Array<{ amount?: number; address?: string }>;
}

interface SignedPreview {
  tx: Transaction;
  inputTotal: number;
  sendAmount: number;
  feeAmount: number;
  changeAmount: number;
  senderName: string;
  senderPrivateKey: string;
  recipientAddr: string;
}

const shortHash = (val: string, len = 10) =>
  val.length > len ? `${val.slice(0, len)}…` : val;

const extractMempoolTxs = (data: unknown): PendingTx[] => {
  if (Array.isArray(data)) return data as PendingTx[];
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const list = obj.txs ?? obj.transactions ?? obj.mempool;
    if (Array.isArray(list)) return list as PendingTx[];
  }
  return [];
};

export function WalletsTransfer({
  nodeUrl,
  wallets,
  onAddWallet,
  onRemoveWallet,
  onGoToMiner,
}: WalletsTransferProps) {
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [utxoMap, setUtxoMap] = useState<
    Record<string, { balance: number; utxos: UtxoItem[] }>
  >({});
  const [mempoolTxs, setMempoolTxs] = useState<PendingTx[]>([]);
  const [loadingBalances, setLoadingBalances] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [visibleKeys, setVisibleKeys] = useState<Record<string, boolean>>({});

  // Transfer formu
  const [senderAddr, setSenderAddr] = useState<string>("");
  const [selectedUtxoKeys, setSelectedUtxoKeys] = useState<string[]>([]);
  const [recipientAddr, setRecipientAddr] = useState<string>("");
  const [amount, setAmount] = useState<string>("1500");
  const [fee, setFee] = useState<string>("0");

  // 2 adımlı imza önizleme
  const [signing, setSigning] = useState(false);
  const [signedPreview, setSignedPreview] = useState<SignedPreview | null>(null);
  const [showPreviewKey, setShowPreviewKey] = useState(false);
  const [showRawSigned, setShowRawSigned] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [txSuccess, setTxSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pendingOutpointMap = new Map<string, string>();
  for (const tx of mempoolTxs) {
    for (const inp of tx.inputs ?? []) {
      if (inp.txid !== undefined && inp.vout !== undefined) {
        pendingOutpointMap.set(`${inp.txid}:${inp.vout}`, tx.txid ?? "bekliyor");
      }
    }
  }

  const fetchAllState = async () => {
    setLoadingBalances(true);
    try {
      const mempoolPromise = api
        .getMempool(nodeUrl)
        .then(extractMempoolTxs)
        .catch(() => [] as PendingTx[]);

      const balancesPromise =
        wallets.length === 0
          ? Promise.resolve(
              {} as Record<string, { balance: number; utxos: UtxoItem[] }>
            )
          : Promise.all(
              wallets.map(async (w) => {
                const res = await api.getAddressUtxos(w.address, nodeUrl);
                return [
                  w.address,
                  { balance: res.balance, utxos: res.utxos },
                ] as const;
              })
            ).then((entries) => Object.fromEntries(entries));

      const [pending, balances] = await Promise.all([
        mempoolPromise,
        balancesPromise,
      ]);
      setMempoolTxs(pending);
      setUtxoMap(balances);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bakiyeler alınamadı");
    } finally {
      setLoadingBalances(false);
    }
  };

  useEffect(() => {
    fetchAllState();
    if (!senderAddr && wallets.length > 0) {
      setSenderAddr(wallets[0].address);
    }
  }, [wallets, nodeUrl]);

  const handleCreateWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newName.trim() || `Cüzdan ${wallets.length + 1}`;
    setCreating(true);
    setError(null);
    try {
      const kp = await api.createWallet(nodeUrl);
      onAddWallet({ name: label, ...kp });
      setNewName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cüzdan oluşturulamadı");
    } finally {
      setCreating(false);
    }
  };

  const copyAddress = (addr: string) => {
    navigator.clipboard.writeText(addr);
    setCopiedAddr(addr);
    setTimeout(() => setCopiedAddr(null), 1500);
  };

  const clearPreview = () => {
    setSignedPreview(null);
    setShowRawSigned(false);
  };

  const senderWallet = wallets.find((w) => w.address === senderAddr);
  const senderUtxos = senderAddr ? utxoMap[senderAddr]?.utxos || [] : [];

  const toggleUtxo = (key: string) => {
    clearPreview();
    setSelectedUtxoKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const selectedUtxos = senderUtxos.filter((u) =>
    selectedUtxoKeys.includes(`${u.txid}:${u.vout}`)
  );
  const hasLockedSelected = selectedUtxos.some((u) =>
    pendingOutpointMap.has(`${u.txid}:${u.vout}`)
  );

  const inputTotal = selectedUtxos.reduce((sum, u) => sum + u.amount, 0);
  const parsedAmount = parseInt(amount, 10) || 0;
  const parsedFee = Math.max(0, parseInt(fee, 10) || 0);
  const changeAmount = inputTotal - parsedAmount - parsedFee;

  const canSign =
    Boolean(senderWallet) &&
    selectedUtxos.length > 0 &&
    recipientAddr.trim().length > 0 &&
    parsedAmount > 0 &&
    changeAmount >= 0;

  const handleSignPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!senderWallet || !canSign) return;
    setSigning(true);
    setError(null);
    setTxSuccess(null);
    clearPreview();

    try {
      const outputs: { amount: number; address: string }[] = [
        { amount: parsedAmount, address: recipientAddr.trim() },
      ];
      if (changeAmount > 0) {
        outputs.push({ amount: changeAmount, address: senderWallet.address });
      }

      const signedTx = await api.signTx(
        {
          inputs: selectedUtxos.map((u) => ({ txid: u.txid, vout: u.vout })),
          outputs,
          private_key: senderWallet.private_key,
        },
        nodeUrl
      );

      setSignedPreview({
        tx: signedTx,
        inputTotal,
        sendAmount: parsedAmount,
        feeAmount: parsedFee,
        changeAmount,
        senderName: senderWallet.name,
        senderPrivateKey: senderWallet.private_key,
        recipientAddr: recipientAddr.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "İmzalama başarısız");
    } finally {
      setSigning(false);
    }
  };

  const handleBroadcast = async () => {
    if (!signedPreview) return;
    setBroadcasting(true);
    setError(null);
    setTxSuccess(null);
    try {
      const res = await api.submitTx(signedPreview.tx, nodeUrl);
      setTxSuccess(res.txid);
      clearPreview();
      setSelectedUtxoKeys([]);
      await fetchAllState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transfer reddedildi");
    } finally {
      setBroadcasting(false);
    }
  };

  const findWalletName = (addr?: string) => {
    if (!addr) return "?";
    const found = wallets.find((w) => w.address === addr);
    return found ? `${found.name} (${shortHash(addr, 8)})` : shortHash(addr, 12);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-400">
            ECDSA (secp256k1)
          </span>
          <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-xs font-semibold text-indigo-300">
            UTXO Modeli
          </span>
          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
            Mempool: {mempoolTxs.length} tx
          </span>
        </div>
        <button
          type="button"
          onClick={fetchAllState}
          disabled={loadingBalances}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingBalances ? "animate-spin" : ""}`}
          />
          Bakiyeleri & Mempool&apos;u Yenile
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          <strong>Hata / Ret:</strong> {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* SOL SÜTUN: CÜZDANLAR */}
        <div className="space-y-4">
          <form
            onSubmit={handleCreateWallet}
            className="flex gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-4"
          >
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Cüzdan adı (Örn: Alice, Bob, Carol)"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Oluştur
            </button>
          </form>

          {wallets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/40 p-6 text-center text-sm text-slate-400">
              Henüz cüzdan yok. Başlamak için yukarıdan <strong>Alice</strong> ve{" "}
              <strong>Bob</strong> oluştur.
            </div>
          ) : (
            <div className="space-y-3">
              {wallets.map((w) => {
                const info = utxoMap[w.address] || { balance: 0, utxos: [] };
                const lockedBalance = info.utxos
                  .filter((u) => pendingOutpointMap.has(`${u.txid}:${u.vout}`))
                  .reduce((sum, u) => sum + u.amount, 0);
                const freeBalance = info.balance - lockedBalance;
                const showKey = !!visibleKeys[w.address];

                return (
                  <div
                    key={w.address}
                    className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Wallet className="h-4 w-4 text-emerald-400" />
                        <span className="font-semibold text-slate-100">
                          {w.name}
                        </span>
                      </div>
                      <div className="flex items-start gap-3">
                        <div className="text-right">
                          <div className="font-mono text-lg font-bold text-emerald-400">
                            {info.balance} birim
                          </div>
                          {lockedBalance > 0 && (
                            <div className="text-[11px] text-amber-300">
                              Kullanılabilir: {freeBalance} • Kilitli:{" "}
                              {lockedBalance}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveWallet(w.address)}
                          title="Cüzdanı sil"
                          className="mt-1 text-slate-500 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-300">
                      <span className="truncate">Adres: {w.address}</span>
                      <button
                        type="button"
                        onClick={() => copyAddress(w.address)}
                        className="ml-2 text-slate-400 hover:text-emerald-400"
                      >
                        {copiedAddr === w.address ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between rounded bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-400">
                      <span className="truncate">
                        Gizli Anahtar:{" "}
                        {showKey ? w.private_key : "••••••••••••••••••••••••"}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleKeys((p) => ({
                            ...p,
                            [w.address]: !p[w.address],
                          }))
                        }
                        className="ml-2 text-slate-400 hover:text-slate-200"
                      >
                        {showKey ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                        UTXO Banknotları ({info.utxos.length})
                      </div>
                      {info.utxos.length === 0 ? (
                        <div className="text-xs text-slate-500">
                          Coin yok. Madenci sekmesinden bu adrese blok kazdır.
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {info.utxos.map((u) => {
                            const key = `${u.txid}:${u.vout}`;
                            const lockedTx = pendingOutpointMap.get(key);
                            return (
                              <span
                                key={key}
                                title={
                                  lockedTx
                                    ? `Mempool'da kilitli (${shortHash(lockedTx, 12)}) — blok kazılana kadar onaylı UTXO havuzunda görünür`
                                    : "Harcanmaya hazır onaylı UTXO"
                                }
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-xs ${
                                  lockedTx
                                    ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                }`}
                              >
                                {lockedTx && <Lock className="h-3 w-3" />}
                                {u.txid.slice(0, 6)}…:{u.vout} •{" "}
                                <strong>{u.amount}</strong>
                                {lockedTx && (
                                  <span className="font-sans text-[10px]">
                                    (kilitli)
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* SAĞ SÜTUN: 2 ADIMLI İMZALI TRANSFER */}
        <div className="space-y-4">
          <form
            onSubmit={handleSignPreview}
            className="h-fit space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Send className="h-4 w-4 text-emerald-400" />
                2 Adımlı İmzalı Transfer (ECDSA)
              </div>
              <span className="text-[11px] text-slate-400">
                Önce imzala, sonra yayınla
              </span>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                1. Gönderen Cüzdan
              </label>
              <select
                value={senderAddr}
                onChange={(e) => {
                  setSenderAddr(e.target.value);
                  setSelectedUtxoKeys([]);
                  clearPreview();
                }}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Cüzdan seç...</option>
                {wallets.map((w) => (
                  <option key={w.address} value={w.address}>
                    {w.name} ({utxoMap[w.address]?.balance ?? 0} birim)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                2. Harcanacak Banknotları (UTXO) Seç
              </label>
              {senderUtxos.length === 0 ? (
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-500">
                  Seçili cüzdanın harcanabilir UTXO&apos;su yok.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {senderUtxos.map((u) => {
                    const key = `${u.txid}:${u.vout}`;
                    const checked = selectedUtxoKeys.includes(key);
                    const lockedTx = pendingOutpointMap.get(key);
                    return (
                      <label
                        key={key}
                        className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 font-mono text-xs transition ${
                          checked
                            ? lockedTx
                              ? "border-amber-500 bg-amber-500/15 text-amber-200"
                              : "border-emerald-500 bg-emerald-500/10 text-emerald-200"
                            : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleUtxo(key)}
                            className="accent-emerald-500"
                          />
                          <span>
                            {u.txid.slice(0, 10)}… (vout #{u.vout})
                          </span>
                          {lockedTx && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 font-sans text-[10px] text-amber-300">
                              <Lock className="h-2.5 w-2.5" />
                              Mempool&apos;da kilitli
                            </span>
                          )}
                        </div>
                        <span className="font-bold text-emerald-400">
                          +{u.amount}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              {hasLockedSelected && (
                <p className="mt-1.5 text-[11px] text-amber-300">
                  Kilitli bir UTXO seçtin: imzalanabilir ama yayınladığında backend{" "}
                  <code>DoubleSpend</code> hatasıyla reddedecektir.
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                3. Alıcı Adres
              </label>
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {wallets
                  .filter((w) => w.address !== senderAddr)
                  .map((w) => (
                    <button
                      key={w.address}
                      type="button"
                      onClick={() => {
                        clearPreview();
                        setRecipientAddr(w.address);
                      }}
                      className={`rounded-md border px-2 py-1 text-xs transition ${
                        recipientAddr === w.address
                          ? "border-indigo-400 bg-indigo-500/20 text-indigo-200"
                          : "border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
                      }`}
                    >
                      {w.name}
                    </button>
                  ))}
              </div>
              <input
                type="text"
                value={recipientAddr}
                onChange={(e) => {
                  clearPreview();
                  setRecipientAddr(e.target.value);
                }}
                placeholder="Alıcı hex adresi..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  4. Gönderilecek Tutar
                </label>
                <input
                  type="number"
                  min={1}
                  value={amount}
                  onChange={(e) => {
                    clearPreview();
                    setAmount(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Madenci Ücreti (Fee)
                </label>
                <input
                  type="number"
                  min={0}
                  value={fee}
                  onChange={(e) => {
                    clearPreview();
                    setFee(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Seçilen Girdi Toplamı:</span>
                <span className="font-mono text-slate-200">{inputTotal}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Alıcıya Gidecek:</span>
                <span className="font-mono text-emerald-400">
                  {parsedAmount}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Madenciye Gidecek (Fee):</span>
                <span className="font-mono text-indigo-300">{parsedFee}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Gönderene Para Üstü (Change UTXO):</span>
                <span
                  className={`font-mono ${
                    changeAmount < 0
                      ? "font-bold text-red-400"
                      : "text-amber-300"
                  }`}
                >
                  {changeAmount < 0 ? "Yetersiz girdi!" : changeAmount}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={!canSign || signing}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <KeyRound className="h-4 w-4" />
              {signing
                ? "ECDSA İmzalanıyor..."
                : "Adım 1: Private Key ile İmzala (Önizle)"}
            </button>
          </form>

          {/* Adım 2: Üretilen ECDSA imzasını incele ve Mempool'a yayınla */}
          {signedPreview && (
            <div className="space-y-3 rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-indigo-200">
                  İşlem İmzalandı (Henüz Ağa Gönderilmedi)
                </div>
                <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                  POST /dev/sign ✓
                </span>
              </div>

              <div className="space-y-2 rounded-lg bg-slate-950/80 p-3 font-mono text-[11px]">
                <div>
                  <span className="text-slate-400">txid: </span>
                  <span className="break-all text-emerald-300">
                    {signedPreview.tx.txid}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-slate-400">
                    Kullanılan gizli anahtar ({signedPreview.senderName}):{" "}
                    <span className="text-amber-300">
                      {showPreviewKey
                        ? signedPreview.senderPrivateKey
                        : "•••••••••••••• (yalnızca imzalama için kullanıldı, ağa GİTMEZ)"}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPreviewKey((p) => !p)}
                    className="text-slate-400 hover:text-slate-200"
                  >
                    {showPreviewKey ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                {signedPreview.tx.inputs.map((inp, idx) => {
                  const rawInp = inp as unknown as Record<string, unknown>;
                  const pubKey = String(
                    rawInp.public_key ?? rawInp.pubkey ?? ""
                  );
                  return (
                    <div
                      key={idx}
                      className="space-y-1 border-t border-slate-800 pt-2"
                    >
                      <div className="text-slate-400">
                        Girdi #{idx}: {shortHash(inp.txid, 12)}:{inp.vout}
                      </div>
                      {pubKey && (
                        <div className="break-all">
                          <span className="text-slate-400">public_key: </span>
                          <span className="text-sky-300">{pubKey}</span>
                        </div>
                      )}
                      <div className="break-all">
                        <span className="text-slate-400">
                          ECDSA signature:{" "}
                        </span>
                        <span className="text-indigo-300">{inp.signature}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleBroadcast}
                  disabled={broadcasting}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {broadcasting
                    ? "Yayınlanıyor..."
                    : "Adım 2: Mempool'a Yayınla (POST /tx)"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowRawSigned((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  {showRawSigned ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" /> JSON Gizle
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" /> JSON Gör
                    </>
                  )}
                </button>
              </div>

              {showRawSigned && (
                <pre className="max-h-48 overflow-auto rounded-lg bg-slate-950 p-2.5 font-mono text-[10px] text-slate-300">
                  {JSON.stringify(signedPreview.tx, null, 2)}
                </pre>
              )}
            </div>
          )}

          {txSuccess && (
            <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              <div className="font-semibold">
                İşlem Mempool&apos;a (bekleme odasına) eklendi! UTXO&apos;n artık
                kilitli olarak işaretlendi.
              </div>
              <div className="break-all font-mono text-[11px]">
                TXID: {txSuccess}
              </div>
              <button
                type="button"
                onClick={onGoToMiner}
                className="inline-flex items-center gap-1 font-semibold text-emerald-300 underline hover:text-emerald-200"
              >
                Onaylamak için Madenci sekmesine git{" "}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* MEMPOOL BEKLEME ODASI (FIFO) */}
      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Clock className="h-4 w-4 text-amber-400" />
            Mempool Bekleme Odası ({mempoolTxs.length} işlem)
          </div>
          <span className="text-[11px] text-slate-400">
            Sıralama: FIFO (geliş sırası) — <code>blockchain.py</code> bu sırayla
            bloğa paketler
          </span>
        </div>

        {mempoolTxs.length === 0 ? (
          <div className="text-xs text-slate-500">
            Bekleyen işlem yok. Yukarıdan imzalı bir transfer yayınladığında
            burada sıraya girecek.
          </div>
        ) : (
          <div className="space-y-2">
            {mempoolTxs.map((tx, idx) => (
              <div
                key={tx.txid ?? idx}
                className="flex flex-col gap-1.5 rounded-lg border border-amber-500/30 bg-slate-950 p-3 font-mono text-xs md:flex-row md:items-center md:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-300">
                      Sıra #{idx + 1}
                    </span>
                    <span className="break-all text-slate-200">
                      {tx.txid ?? "tx"}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Girdiler:{" "}
                    {(tx.inputs ?? [])
                      .map((inp) => `${shortHash(inp.txid ?? "", 8)}:${inp.vout}`)
                      .join(", ")}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {(tx.outputs ?? []).map((out, oIdx) => (
                    <span
                      key={oIdx}
                      className="rounded border border-slate-800 bg-slate-900 px-2 py-0.5 text-emerald-300"
                    >
                      +{out.amount} → {findWalletName(out.address)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}