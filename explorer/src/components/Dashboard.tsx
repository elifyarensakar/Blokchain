import { useEffect, useState } from "react";
import { Blocks, Cpu, Layers, Pickaxe, RefreshCw, ChevronDown, ChevronUp } from "lucide-react";
import { api } from "../api/client";
import type { Block, ChainResponse, MempoolResponse } from "../api/types";

interface DashboardProps {
  nodeUrl: string;
}

export function Dashboard({ nodeUrl }: DashboardProps) {
  const [chain, setChain] = useState<ChainResponse | null>(null);
  const [mempool, setMempool] = useState<MempoolResponse | null>(null);
  const [peerCount, setPeerCount] = useState<number>(0);
  const [minerAddress, setMinerAddress] = useState<string>(
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  );
  const [expandedHeight, setExpandedHeight] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [mining, setMining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [chainData, mempoolData, peersData] = await Promise.all([
        api.getChain(nodeUrl),
        api.getMempool(nodeUrl),
        api.getPeers(nodeUrl),
      ]);
      setChain(chainData);
      setMempool(mempoolData);
      setPeerCount(peersData.peers.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Düğüme bağlanılamadı");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [nodeUrl]);

  const handleMine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!minerAddress.trim()) return;
    setMining(true);
    setError(null);
    try {
      const newBlock = await api.mineBlock(minerAddress.trim(), nodeUrl);
      setExpandedHeight(newBlock.height);
      await fetchData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Blok kazılamadı");
    } finally {
      setMining(false);
    }
  };

  const blocksReversed: Block[] = chain ? [...chain.blocks].reverse() : [];

  return (
    <div className="space-y-6">
      {/* Hata Bandı */}
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          <strong>Bağlantı / API Hatası:</strong> {error} (Backend çalışıyor mu?{" "}
          <code className="font-mono">{nodeUrl}</code>)
        </div>
      )}

      {/* Özet Kartları */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard
          icon={<Blocks className="h-5 w-5 text-emerald-400" />}
          label="Zincir Yüksekliği"
          value={chain ? `#${chain.height}` : "-"}
        />
        <StatCard
          icon={<Cpu className="h-5 w-5 text-indigo-400" />}
          label="Zorluk (Difficulty)"
          value={chain ? `${chain.difficulty} sıfır` : "-"}
        />
        <StatCard
          icon={<Layers className="h-5 w-5 text-amber-400" />}
          label="Mempool (Bekleyen)"
          value={mempool ? `${mempool.count} tx` : "-"}
        />
        <StatCard
          icon={<RefreshCw className="h-5 w-5 text-cyan-400" />}
          label="Bağlı Komşu (Peer)"
          value={`${peerCount}`}
        />
      </div>

      {/* Madencilik (Mining) Paneli */}
      <form
        onSubmit={handleMine}
        className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4 md:flex-row md:items-center"
      >
        <div className="flex-1">
          <label className="mb-1 block text-xs font-medium text-slate-400">
            Madenci Adresi (Blok ödülü 5000 birim bu adrese gider)
          </label>
          <input
            type="text"
            value={minerAddress}
            onChange={(e) => setMinerAddress(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            placeholder="40 karakterlik hex adres..."
          />
        </div>
        <div className="flex gap-2 md:pt-5">
          <button
            type="submit"
            disabled={mining}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Pickaxe className="h-4 w-4" />
            {mining ? "Kazılıyor..." : "Blok Kaz"}
          </button>
          <button
            type="button"
            onClick={fetchData}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </form>

      {/* Blok Listesi */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          Onaylanmış Bloklar ({blocksReversed.length})
        </h2>

        {blocksReversed.map((block) => {
          const isOpen = expandedHeight === block.height;
          return (
            <div
              key={block.hash}
              className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60"
            >
              <button
                type="button"
                onClick={() => setExpandedHeight(isOpen ? null : block.height)}
                className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-slate-800/60"
              >
                <div className="flex items-center gap-4">
                  <span className="rounded-md bg-emerald-500/15 px-2.5 py-1 font-mono text-sm font-bold text-emerald-400">
                    #{block.height}
                  </span>
                  <div>
                    <div className="font-mono text-xs text-slate-200">
                      {block.hash}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {block.txs.length} işlem • Nonce: {block.nonce} • Zorluk:{" "}
                      {block.difficulty}
                    </div>
                  </div>
                </div>
                {isOpen ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </button>

              {isOpen && (
                <div className="space-y-3 border-t border-slate-800 bg-slate-950/60 px-4 py-3 text-xs">
                  <div className="grid gap-2 md:grid-cols-2">
                    <div>
                      <span className="text-slate-500">Prev Hash:</span>
                      <div className="break-all font-mono text-slate-300">
                        {block.prev_hash}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500">Merkle Root:</span>
                      <div className="break-all font-mono text-indigo-300">
                        {block.merkle_root}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 font-semibold text-slate-400">
                      İşlemler ({block.txs.length})
                    </div>
                    {block.txs.length === 0 ? (
                      <div className="text-slate-500">Genesis bloğu (işlem yok)</div>
                    ) : (
                      <div className="space-y-2">
                        {block.txs.map((tx) => (
                          <div
                            key={tx.txid}
                            className="rounded-lg border border-slate-800 bg-slate-900 p-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-emerald-300">
                                TXID: {tx.txid}
                              </span>
                              {tx.inputs.length === 0 && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                  COINBASE
                                </span>
                              )}
                            </div>
                            <div className="mt-1.5 flex flex-wrap gap-2 text-slate-300">
                              {tx.outputs.map((out, idx) => (
                                <span
                                  key={idx}
                                  className="rounded bg-slate-800 px-2 py-0.5 font-mono"
                                >
                                  +{out.amount} → {out.address.slice(0, 12)}...
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex items-center gap-2 text-xs text-slate-400">
        {icon}
        <span>{label}</span>
      </div>
      <div className="mt-2 font-mono text-2xl font-bold text-slate-100">
        {value}
      </div>
    </div>
  );
}