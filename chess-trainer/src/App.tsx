import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { Chess, type Square, type PieceSymbol, type Color } from "chess.js";
import { Chessground } from "chessground";
import type { Api } from "chessground/api";
import type { Key } from "chessground/types";

import "chessground/assets/chessground.base.css";
import "chessground/assets/chessground.brown.css";
import "chessground/assets/chessground.cburnett.css";
import "./App.css";

interface GhostTrail {
  id: number;
  xPercent: number;
  yPercent: number;
  pieceClass: string;
  delayMs: number;
}

function squareToPercent(sq: string, orientation: "white" | "black") {
  const file = sq.charCodeAt(0) - 97; // 0..7
  const rank = parseInt(sq[1], 10) - 1; // 0..7
  const col = orientation === "white" ? file : 7 - file;
  const row = orientation === "white" ? 7 - rank : rank;
  return { x: col * 12.5, y: row * 12.5 };
}

function getPieceClass(color: Color, type: PieceSymbol) {
  const colorName = color === "w" ? "white" : "black";
  const typeMap: Record<PieceSymbol, string> = {
    p: "pawn",
    n: "knight",
    b: "bishop",
    r: "rook",
    q: "queen",
    k: "king",
  };
  return `${typeMap[type]} ${colorName}`;
}

export default function App() {
  const [game, setGame] = useState(() => new Chess());
  const [boardOrientation, setBoardOrientation] = useState<"white" | "black">("white");
  const [pendingPromotion, setPendingPromotion] = useState<{ orig: string; dest: string } | null>(null);
  const [motionTrails, setMotionTrails] = useState(true);
  const [ghosts, setGhosts] = useState<GhostTrail[]>([]);

  // History navigation step (0 = starting position, N = latest position)
  const [step, setStep] = useState(0);

  const boardRef = useRef<HTMLDivElement>(null);
  const groundRef = useRef<Api | null>(null);
  const historyEndRef = useRef<HTMLDivElement>(null);
  const isLocalMoveRef = useRef(false);
  const ghostIdRef = useRef(0);

  const fullHistoryVerbose = useMemo(() => game.history({ verbose: true }), [game]);
  const rawHistory = useMemo(() => game.history(), [game]);

  useEffect(() => {
    setStep(rawHistory.length);
  }, [rawHistory.length]);

  useEffect(() => {
    if (step === rawHistory.length) {
      historyEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [step, rawHistory.length]);

  const displayGame = useMemo(() => {
    const g = new Chess();
    const limit = Math.min(step, fullHistoryVerbose.length);
    for (let i = 0; i < limit; i++) {
      if (fullHistoryVerbose[i]) {
        g.move(fullHistoryVerbose[i]);
      }
    }
    return g;
  }, [fullHistoryVerbose, step]);

  // Spawn lightweight ghost trail between two squares
  const triggerTrail = useCallback(
    (orig: string, dest: string, color: Color, type: PieceSymbol) => {
      if (!motionTrails) return;
      const start = squareToPercent(orig, boardOrientation);
      const end = squareToPercent(dest, boardOrientation);
      const pieceClass = getPieceClass(color, type);

      const trailOffsets = [0.25, 0.55, 0.8];
      const newGhosts: GhostTrail[] = trailOffsets.map((t, idx) => ({
        id: ++ghostIdRef.current,
        xPercent: start.x + (end.x - start.x) * t,
        yPercent: start.y + (end.y - start.y) * t,
        pieceClass,
        delayMs: idx * 22,
      }));

      setGhosts((prev) => [...prev, ...newGhosts]);
      setTimeout(() => {
        const ids = new Set(newGhosts.map((g) => g.id));
        setGhosts((prev) => prev.filter((g) => !ids.has(g.id)));
      }, 420);
    },
    [motionTrails, boardOrientation]
  );

  const toDests = useCallback((chess: Chess) => {
    const dests = new Map<Key, Key[]>();
    const moves = chess.moves({ verbose: true });
    moves.forEach((m) => {
      const from = m.from as Key;
      const to = m.to as Key;
      if (!dests.has(from)) {
        dests.set(from, []);
      }
      dests.get(from)!.push(to);
    });
    return dests;
  }, []);

  const toColor = useCallback((chess: Chess) => {
    return chess.turn() === "w" ? "white" : "black";
  }, []);

  const onMove = useCallback(
    (orig: string, dest: string) => {
      if (step < rawHistory.length) return;

      const piece = displayGame.get(orig as Square);
      const isWhitePromotion = piece?.type === "p" && piece.color === "w" && dest[1] === "8";
      const isBlackPromotion = piece?.type === "p" && piece.color === "b" && dest[1] === "1";

      if (isWhitePromotion || isBlackPromotion) {
        setPendingPromotion({ orig, dest });
        return;
      }

      const gameCopy = new Chess();
      rawHistory.forEach((m) => gameCopy.move(m));
      try {
        const move = gameCopy.move({ from: orig, to: dest });
        if (move) {
          triggerTrail(orig, dest, move.color, move.piece);
          isLocalMoveRef.current = true;
          setGame(gameCopy);
        }
      } catch {
        // Illegal move
      }
    },
    [displayGame, rawHistory, step, triggerTrail]
  );

  const handlePromotion = useCallback(
    (promotionPiece: "q" | "r" | "b" | "n") => {
      if (!pendingPromotion) return;

      const gameCopy = new Chess();
      rawHistory.forEach((m) => gameCopy.move(m));
      try {
        const move = gameCopy.move({
          from: pendingPromotion.orig,
          to: pendingPromotion.dest,
          promotion: promotionPiece,
        });

        if (move) {
          triggerTrail(pendingPromotion.orig, pendingPromotion.dest, move.color, promotionPiece);
          isLocalMoveRef.current = true;
          setGame(gameCopy);
        }
      } catch {
        // Illegal move
      }
      setPendingPromotion(null);
    },
    [pendingPromotion, rawHistory, triggerTrail]
  );

  const onMoveRef = useRef(onMove);
  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);

  useEffect(() => {
    if (!boardRef.current) return;

    const ground = Chessground(boardRef.current, {
      fen: displayGame.fen(),
      orientation: boardOrientation,
      turnColor: toColor(displayGame),
      movable: {
        color: step === rawHistory.length ? toColor(displayGame) : undefined,
        free: false,
        dests: step === rawHistory.length ? toDests(displayGame) : new Map(),
        events: {
          after: (orig: Key, dest: Key) => onMoveRef.current(orig, dest),
        },
      },
      animation: {
        enabled: true,
        duration: 220,
      },
    });

    groundRef.current = ground;

    return () => {
      ground.destroy();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!groundRef.current) return;

    if (isLocalMoveRef.current) {
      isLocalMoveRef.current = false;
      return;
    }

    const history = displayGame.history({ verbose: true });
    const lastMove =
      history.length > 0
        ? ([history[history.length - 1].from as Key, history[history.length - 1].to as Key] as [Key, Key])
        : undefined;

    const isLive = step === rawHistory.length;

    groundRef.current.set({
      fen: displayGame.fen(),
      orientation: boardOrientation,
      turnColor: toColor(displayGame),
      check: displayGame.inCheck(),
      lastMove,
      movable: {
        color: isLive ? toColor(displayGame) : undefined,
        dests: isLive ? toDests(displayGame) : new Map(),
      },
      animation: {
        enabled: true,
        duration: 220,
      },
    });
  }, [displayGame, boardOrientation, toColor, toDests, step, rawHistory.length]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "ArrowLeft") {
        setStep((s) => Math.max(0, s - 1));
      } else if (e.key === "ArrowRight") {
        setStep((s) => Math.min(rawHistory.length, s + 1));
      } else if (e.key === "ArrowUp") {
        setStep(0);
      } else if (e.key === "ArrowDown") {
        setStep(rawHistory.length);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [rawHistory.length]);

  function undoMove() {
    if (rawHistory.length === 0) return;
    const gameCopy = new Chess();
    for (let i = 0; i < rawHistory.length - 1; i++) {
      gameCopy.move(rawHistory[i]);
    }
    isLocalMoveRef.current = true;
    setGame(gameCopy);
  }

  function resetGame() {
    isLocalMoveRef.current = true;
    setGame(new Chess());
    setPendingPromotion(null);
    setGhosts([]);
  }

  const movePairs: { white: string; black?: string }[] = [];
  for (let i = 0; i < rawHistory.length; i += 2) {
    movePairs.push({ white: rawHistory[i], black: rawHistory[i + 1] });
  }

  let status = `${displayGame.turn() === "w" ? "White" : "Black"} to move`;
  if (displayGame.isCheckmate()) {
    status = `Checkmate! ${displayGame.turn() === "w" ? "Black" : "White"} wins`;
  } else if (displayGame.isDraw()) {
    status = "Draw";
  } else if (displayGame.inCheck()) {
    status += " • Check";
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px",
        gap: "16px",
      }}
    >
      {/* Top Status Bar */}
      <div
        style={{
          width: "770px",
          maxWidth: "92vw",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          backgroundColor: "#262421",
          padding: "12px 18px",
          borderRadius: "8px",
          boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
        }}
      >
        <span style={{ fontWeight: 700, fontSize: "1.05rem", color: "#ffffff" }}>LoneChess</span>
        <span
          style={{
            backgroundColor: displayGame.inCheck() ? "#c33" : "#363431",
            color: "#fff",
            padding: "5px 12px",
            borderRadius: "6px",
            fontSize: "0.9rem",
            fontWeight: 600,
          }}
        >
          {step < rawHistory.length ? `Viewing Move ${step} / ${rawHistory.length}` : status}
        </span>
      </div>

      {/* Main Content: Board + Move History Window */}
      <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", justifyContent: "center" }}>
        {/* Chessground Board Container */}
        <div
          style={{
            width: "520px",
            height: "520px",
            maxWidth: "92vw",
            maxHeight: "92vw",
            borderRadius: "6px",
            overflow: "hidden",
            boxShadow: "0 10px 30px rgba(0,0,0,0.55)",
            position: "relative",
          }}
          className="brown cburnett"
        >
          <div ref={boardRef} style={{ width: "100%", height: "100%" }} />

          {/* Ghost Motion Trail Overlay */}
          <div
            className="cg-wrap"
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              width: "100%",
              height: "100%",
            }}
          >
            {ghosts.map((g) => (
              <div
                key={g.id}
                className={`ghost-piece ${g.pieceClass}`}
                style={{
                  left: `${g.xPercent}%`,
                  top: `${g.yPercent}%`,
                  animationDelay: `${g.delayMs}ms`,
                }}
              />
            ))}
          </div>

          {/* Promotion Dialog Modal Overlay */}
          {pendingPromotion && (
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: "100%",
                backgroundColor: "rgba(0, 0, 0, 0.65)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "14px",
                zIndex: 100,
              }}
            >
              <div style={{ color: "#fff", fontWeight: 700, fontSize: "1.2rem" }}>Choose Promotion Piece</div>
              <div style={{ display: "flex", gap: "10px" }}>
                <button onClick={() => handlePromotion("q")} style={promoBtnStyle}>♕ Queen</button>
                <button onClick={() => handlePromotion("r")} style={promoBtnStyle}>♖ Rook</button>
                <button onClick={() => handlePromotion("b")} style={promoBtnStyle}>♗ Bishop</button>
                <button onClick={() => handlePromotion("n")} style={promoBtnStyle}>♘ Knight</button>
              </div>
            </div>
          )}
        </div>

        {/* Move History Sidebar Window + Navigation Controls */}
        <div
          style={{
            width: "230px",
            height: "520px",
            backgroundColor: "#262421",
            borderRadius: "8px",
            boxShadow: "0 10px 30px rgba(0,0,0,0.55)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            border: "1px solid #3a3835",
          }}
        >
          <div
            style={{
              padding: "12px 16px",
              borderBottom: "1px solid #3a3835",
              fontWeight: 700,
              color: "#fff",
              fontSize: "0.95rem",
            }}
          >
            Move History
          </div>

          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "8px 12px",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
            }}
          >
            {movePairs.map((pair, index) => {
              const whiteMoveIndex = index * 2 + 1;
              const blackMoveIndex = index * 2 + 2;

              return (
                <div key={index} style={{ display: "flex", fontSize: "0.9rem", padding: "4px 6px", borderRadius: "4px" }}>
                  <span style={{ width: "36px", color: "#888", fontWeight: 600 }}>{index + 1}.</span>
                  <span
                    onClick={() => setStep(whiteMoveIndex)}
                    style={{
                      width: "75px",
                      color: "#e0e0e0",
                      fontWeight: 500,
                      cursor: "pointer",
                      borderRadius: "3px",
                      padding: "1px 4px",
                      backgroundColor: step === whiteMoveIndex ? "rgba(255, 255, 51, 0.3)" : "transparent",
                    }}
                  >
                    {pair.white}
                  </span>
                  {pair.black && (
                    <span
                      onClick={() => setStep(blackMoveIndex)}
                      style={{
                        width: "75px",
                        color: "#e0e0e0",
                        fontWeight: 500,
                        cursor: "pointer",
                        borderRadius: "3px",
                        padding: "1px 4px",
                        backgroundColor: step === blackMoveIndex ? "rgba(255, 255, 51, 0.3)" : "transparent",
                      }}
                    >
                      {pair.black}
                    </span>
                  )}
                </div>
              );
            })}
            <div ref={historyEndRef} />
          </div>

          <div style={{ display: "flex", borderTop: "1px solid #3a3835", backgroundColor: "#1e1d1a" }}>
            <button onClick={() => setStep(0)} style={navBtnStyle} title="Start of Game">⏮</button>
            <button onClick={() => setStep((s) => Math.max(0, s - 1))} style={navBtnStyle} title="Previous Move">◀</button>
            <button onClick={() => setStep((s) => Math.min(rawHistory.length, s + 1))} style={navBtnStyle} title="Next Move">▶</button>
            <button onClick={() => setStep(rawHistory.length)} style={navBtnStyle} title="Latest Position">⏭</button>
          </div>
        </div>
      </div>

      {/* Bottom Controls */}
      <div
        style={{
          width: "770px",
          maxWidth: "92vw",
          display: "flex",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <button onClick={undoMove} style={btnStyle}>↩ Undo</button>
        <button onClick={() => setBoardOrientation(boardOrientation === "white" ? "black" : "white")} style={btnStyle}>
          ⇅ Flip Board
        </button>
        <button
          onClick={() => setMotionTrails((v) => !v)}
          style={{
            ...btnStyle,
            borderColor: motionTrails ? "#629924" : "#3a3835",
            color: motionTrails ? "#fff" : "#999",
          }}
        >
          ✨ Trails: {motionTrails ? "ON" : "OFF"}
        </button>
        <button onClick={resetGame} style={btnStyle}>↻ Reset</button>
      </div>
    </div>
  );
}

const btnStyle: React.CSSProperties = {
  flex: 1,
  minWidth: "120px",
  padding: "11px 16px",
  backgroundColor: "#262421",
  color: "#e0e0e0",
  border: "1px solid #3a3835",
  borderRadius: "8px",
  fontSize: "0.95rem",
  fontWeight: 600,
  cursor: "pointer",
};

const navBtnStyle: React.CSSProperties = {
  flex: 1,
  padding: "10px 0",
  backgroundColor: "transparent",
  color: "#ccc",
  border: "none",
  borderRight: "1px solid #3a3835",
  fontSize: "1rem",
  cursor: "pointer",
};

const promoBtnStyle: React.CSSProperties = {
  padding: "10px 14px",
  backgroundColor: "#363431",
  color: "#fff",
  border: "1px solid #555",
  borderRadius: "6px",
  fontWeight: 600,
  cursor: "pointer",
  fontSize: "0.9rem",
};