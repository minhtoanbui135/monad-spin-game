"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import LeaderboardPopup from "./LeaderboardPopup";
import { useAppConfig } from "./AppConfigProvider";

/** ========= Wheel config ========= **/
type Slice = {
  label: string;
  payout: number;
  weight: number;
  multiplier?: number;
};
const SLICES: Slice[] = [
  { label: "100", payout: 100, weight: 20 },
  { label: "1000", payout: 1000, weight: 8 },
  { label: "400", payout: 400, weight: 12 },
  { label: "800", payout: 800, weight: 10 },
  { label: "x2", payout: 0, weight: 1, multiplier: 2 }, // Nhân đôi điểm hiện tại
  { label: "5000", payout: 5000, weight: 4 },
  { label: "0", payout: 0, weight: 10 }, // Điểm 0
  { label: "-200", payout: -200, weight: 8 }, // Điểm âm
]; // 8 lát với các hiệu ứng thú vị

function pickByWeight(s: Slice[]): number {
  const tot = s.reduce((a, b) => a + b.weight, 0);
  let r = Math.random() * tot;
  for (let i = 0; i < s.length; i++) {
    r -= s[i].weight;
    if (r <= 0) return i;
  }
  return s.length - 1;
}

function computeTargetAngle(sliceIndex: number, count: number) {
  const slice = 360 / count;
  // Con trỏ nằm ở đỉnh (12h). Ta đưa tâm lát trúng vào 12h.
  const base = sliceIndex * slice + slice / 2;
  // Random từ 8-10 vòng để có dao động
  const randomSpins = 8 + Math.floor(Math.random() * 3); // 8, 9, hoặc 10
  const full = 360 * randomSpins;
  // quay theo chiều kim đồng hồ → dương để CSS rotateZ quay cùng chiều
  return full + base;
}

interface GameState {
  chosen: null; // giữ để không đổi TS/JSX cũ
  rolls: number[]; // không dùng nữa
  hits: number; // không dùng nữa
  score: number;
  bestScore: number;
  lastRoundScore: number;
  playCount: number; // 0..10
}

interface GameProps {
  playerAddress?: string;
  onScoreChange?: (score: number) => void;
  monadUser?: { username: string } | null;
}

export default function SpinGame({
  playerAddress,
  onScoreChange,
  monadUser,
}: GameProps) {
  const env = useAppConfig();
  const [mounted, setMounted] = useState(false);
  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false);
  const [lastSavedScore, setLastSavedScore] = useState(0);

  const BEST_KEY = "spin-best-score";

  const [gameState, setGameState] = useState<GameState>({
    chosen: null,
    rolls: [],
    hits: 0,
    score: 0,
    bestScore: 0,
    lastRoundScore: 0,
    playCount: 0,
  });

  const [isSpinning, setIsSpinning] = useState(false);
  const [freeSpins, setFreeSpins] = useState(0);
  const [resultIndex, setResultIndex] = useState<number | null>(null);
  const [finalAngle, setFinalAngle] = useState(0);
  const [spinKey, setSpinKey] = useState(0); // force reflow transition khi spin liên tiếp

  const tRef = useRef<NodeJS.Timeout | null>(null);

  const loadBest = () => {
    try {
      return Number(localStorage.getItem(BEST_KEY) || 0);
    } catch {
      return 0;
    }
  };
  const saveBest = (v: number) => {
    try {
      localStorage.setItem(BEST_KEY, String(v));
    } catch {}
  };

  useEffect(() => {
    setMounted(true);
    setGameState((s) => ({ ...s, bestScore: loadBest() }));
    return () => {
      if (tRef.current) clearTimeout(tRef.current);
    };
  }, []);

  useEffect(() => {
    onScoreChange?.(gameState.score);
  }, [gameState.score, onScoreChange]);

  const initializeGame = useCallback(() => {
    const best = loadBest();
    setGameState({
      chosen: null,
      rolls: [],
      hits: 0,
      score: 0,
      bestScore: best,
      lastRoundScore: 0,
      playCount: 0,
    });
    setIsSpinning(false);
    setFreeSpins(0);
    setResultIndex(null);
    setFinalAngle(0);
    setLastSavedScore(0);
  }, []);

  const spinOnce = useCallback(() => {
    if (isSpinning) return;
    const noPaidLeft = gameState.playCount >= 10;
    if (noPaidLeft && freeSpins <= 0) return;

    const k = pickByWeight(SLICES);
    const angle = computeTargetAngle(k, SLICES.length);

    // bắt đầu animation
    setIsSpinning(true);
    setResultIndex(null);
    setSpinKey((v) => v + 1); // reset transition
    // đặt góc đích
    requestAnimationFrame(() => setFinalAngle(angle));

    // “thời gian quay” ~ 3.2s
    if (tRef.current) clearTimeout(tRef.current);
    tRef.current = setTimeout(() => {
      setResultIndex(k);
      setGameState((cur) => {
        const got = SLICES[k];
        let newScore = cur.score + got.payout;
        if (newScore < 0) newScore = 0;
        let nextFree = freeSpins; // (bản này không có ô bonus; nếu cần, bạn thêm ở SLICES và cộng ở đây)

        // trừ lượt
        let nextPlay = cur.playCount;
        if (nextFree > 0) nextFree -= 1;
        else nextPlay = Math.min(10, nextPlay + 1);

        setFreeSpins(nextFree);

        // Xử lý logic cho các trường hợp đặc biệt
        let finalPayout = got.payout;
        let finalScore = newScore;

        if (got.multiplier === 2) {
          if (got.label === "x2") {
            // Nhân đôi điểm hiện tại
            finalPayout = cur.score * 2;
            finalScore = cur.score + finalPayout;
          } else {
            // Nhân đôi điểm của lát này
            finalPayout = got.payout * 2;
            finalScore = cur.score + finalPayout;
          }
        }

        const best = Math.max(cur.bestScore, finalScore);
        if (best > cur.bestScore) saveBest(best);

        return {
          ...cur,
          score: finalScore,
          bestScore: best,
          lastRoundScore: finalPayout,
          playCount: nextPlay,
        };
      });
      setIsSpinning(false);
    }, 4500); // Tăng thời gian để khớp với CSS transition
  }, [isSpinning, gameState.playCount, freeSpins]);

  const isGameLocked = !playerAddress || !monadUser?.username;

  if (!mounted) {
    return (
      <div className="game-container">
        <header className="game-header">
          <h1 className="game-title">Ready to spin? The jackpot awaits.</h1>
        </header>
        <div className="score-panel">
          <button className="score-button current-score">
            <strong>Score:</strong>
            <span className="score-value">0</span>
          </button>
          <button className="score-button play-count">
            <strong>Spins:</strong>
            <span className="score-value">0/10</span>
          </button>
        </div>
        <div className="dice-layout">
          <div className="dice-row">
            <div className="die empty">?</div>
            <div className="die empty">?</div>
            <div className="die empty">?</div>
          </div>
        </div>
        <div className="control-panel">
          <div className="control-buttons">
            <button className="control-button new-game" disabled>
              New Game
            </button>
            <button className="control-button" disabled>
              Spin
            </button>
            <button className="control-button save-score" disabled>
              Save Score
            </button>
          </div>
        </div>
        <div className="choose-grid">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <button key={n} className="choose-btn" disabled>
              {n}
            </button>
          ))}
        </div>
        <div className="choose-hint">Login to play.</div>
      </div>
    );
  }

  return (
    <div className="game-container">
      {/* Header */}
      <header className="game-header">
        <h1 className="game-title">Ready to spin? The jackpot awaits.</h1>
      </header>

      {/* Scores */}
      <div className="score-panel" aria-live="polite">
        <button className="score-button current-score">
          <strong>Score:</strong>
          <span className="score-value">{gameState.score}</span>
        </button>
        <button
          onClick={() => setIsLeaderboardOpen(true)}
          className="score-button leaderboard-btn"
        >
          <span className="score-value">Leaderboard</span>
        </button>
        <button
          className="score-button play-count"
          title={`Free spins: ${freeSpins}`}
        >
          <strong>Spins:</strong>
          <span className="score-value">
            {gameState.playCount}/10{freeSpins > 0 ? ` (+${freeSpins})` : ""}
          </span>
        </button>
      </div>

      {/* Core game area with wheel and legend */}
      <div className="game-core">
        {/* Core (giữ dice-layout/dice-row) */}
        <div className="dice-layout">
          <div className="dice-row" aria-label="Wheel">
            <div className="wheel-wrap">
              <div
                key={spinKey}
                className={`wheel no-img ${isSpinning ? "spinning" : ""}`}
                style={{ transform: `rotate(${finalAngle}deg)` }}
              ></div>

              {/* pointer cố định ở đỉnh */}
              <div className="wheel-pointer" aria-hidden />
              <div className="wheel-cap" aria-hidden />
            </div>
          </div>
        </div>

        {/* Legend card bên phải */}
        <div className="wheel-legend">
          <div className="legend-grid">
            {SLICES.map((slice, index) => (
              <button
                key={index}
                className={`legend-item ${
                  resultIndex === index ? "active" : ""
                }`}
                style={
                  {
                    "--slice-color":
                      index === 0
                        ? "#2A9D6B"
                        : index === 1
                        ? "#C44A4A"
                        : index === 2
                        ? "#D4A93E"
                        : index === 3
                        ? "#8B6CD9"
                        : index === 4
                        ? "#E67A33"
                        : index === 5
                        ? "#3DB8D9"
                        : index === 6
                        ? "#D95A7A"
                        : "#8BCA6A",
                  } as React.CSSProperties
                }
                title={`${slice.label} points (${slice.weight}% chance)`}
              >
                <div className="legend-color"></div>
                <span className="legend-points">{slice.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="control-panel">
        <div className="control-buttons">
          <button
            onClick={initializeGame}
            className="control-button new-game"
            disabled={isGameLocked}
          >
            New Game
          </button>
          <button
            onClick={spinOnce}
            className="control-button"
            disabled={
              isGameLocked ||
              isSpinning ||
              (gameState.playCount >= 10 && freeSpins <= 0)
            }
            title={
              gameState.playCount >= 10 && freeSpins <= 0
                ? "No more spins"
                : "Spin (Space)"
            }
          >
            {isSpinning ? "Spinning..." : "Spin"}
          </button>
          <button
            onClick={async () => {
              if (!playerAddress)
                return alert("Please login to save your score!");
              if (gameState.score === 0)
                return alert("Play to earn some points before saving!");
              if (gameState.score <= lastSavedScore)
                return alert("Score already saved. Get a higher score.");

              try {
                const res = await fetch("/api/save-score", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    playerAddress,
                    scoreAmount: gameState.score,
                  }),
                });
                const json = await res.json();
                if (json.success) {
                  alert(
                    `✅ Saved! Score: ${
                      gameState.score
                    }\nTx: ${json.transactionHash.slice(
                      0,
                      6
                    )}...${json.transactionHash.slice(-4)}`
                  );
                  setLastSavedScore(gameState.score);
                } else throw new Error(json.error || "Save failed");
              } catch (e) {
                alert(
                  `Failed to save score: ${
                    e instanceof Error ? e.message : "Unknown error"
                  }`
                );
              }
            }}
            disabled={
              !playerAddress ||
              gameState.score === 0 ||
              gameState.score <= lastSavedScore
            }
            className="control-button save-score"
          >
            Save Score
          </button>
        </div>
      </div>

      <div className="choose-hint">
        {isGameLocked
          ? !playerAddress
            ? "🔒 Login to play game!"
            : "🔒 Create Monad ID to play"
          : "Tap Spin to play!"}
      </div>

      {/* Leaderboard Popup */}
      <LeaderboardPopup
        isOpen={isLeaderboardOpen}
        onClose={() => setIsLeaderboardOpen(false)}
        playerAddress={playerAddress ?? undefined}
      />
    </div>
  );
}
