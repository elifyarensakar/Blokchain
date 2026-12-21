import { useEffect, useState } from "react";
import { Network, Plus, RefreshCw } from "lucide-react";
import { api } from "../api/client";

interface PeersProps {
  nodeUrl: string;
}

export function Peers({ nodeUrl }: PeersProps) {
  const [peers, setPeers] = useState<string[]>([]);
  const [newPeerUrl, setNewPeerUrl] = useState("http://127.0.0.1:8001");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchPeers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPeers(nodeUrl);
      setPeers(res.peers);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Komşular alınamadı");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPeers();
  }, [nodeUrl]);

  const handleAddPeer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPeerUrl.trim()) return;
    setError(null);
    try {
      const res = await api.addPeer(newPeerUrl.trim(), nodeUrl);
      setPeers(res.peers);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Komşu eklenemedi");
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleAddPeer}
        className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
      >
        <label className="block text-xs font-medium text-slate-400">
          Yeni Komşu Düğüm (Peer) Ekle ve Zinciri Senkronize Et
        </label>
        <div className="flex flex-col gap-2 md:flex-row">
          <input
            type="text"
            value={newPeerUrl}
            onChange={(e) => setNewPeerUrl(e.target.value)}
            placeholder="http://127.0.0.1:8001"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400"
          >
            <Plus className="h-4 w-4" />
            Komşu Ekle
          </button>
          <button
            type="button"
            onClick={fetchPeers}
            className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <Network className="h-4 w-4 text-cyan-400" />
          Bağlı Komşu Düğümler ({peers.length})
        </div>
        {peers.length === 0 ? (
          <div className="text-xs text-slate-400">
            Henüz kayıtlı komşu düğüm yok. İkinci bir terminalde 8001 portundan düğüm başlatıp buradan ekleyebilirsin.
          </div>
        ) : (
          <div className="space-y-2">
            {peers.map((peer) => (
              <div
                key={peer}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-cyan-300"
              >
                <span>{peer}</span>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-400">
                  KAYITLI
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}