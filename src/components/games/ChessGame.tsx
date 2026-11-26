import React, { useState, useEffect, useRef } from 'react';
import { Chess, Square, Move } from 'chess.js';
import { TacticalChessAI } from '../../services/chessEngine';
import { storageService } from '../../services/storage';
import { apiService } from '../../services/api';
import { messagingService } from '../../services/messaging';
import { chessMultiplayer, FriendChessGame } from '../../services/chessMultiplayer';
import { UserProfile } from '../../types';
import { RotateCcw, Undo2, Award, Users, Bot, Swords, RefreshCw, Copy, Check, Globe, UserPlus, Mail, Clock3 } from 'lucide-react';
import confetti from 'canvas-confetti';

interface ChessGameProps {
  onBackToGames?: () => void;
  currentUser: UserProfile;
}

type PlayMode = 'ai' | 'online_mp' | 'local_2p' | 'friends';

function getSavedChessRoom() {
  try {
    const saved = JSON.parse(localStorage.getItem('nexora_online_chess_room') || 'null');
    return saved && typeof saved.code === 'string' && (saved.color === 'w' || saved.color === 'b') ? saved as { code: string; color: 'w' | 'b' } : null;
  } catch { return null; }
}

export const ChessGame: React.FC<ChessGameProps> = ({ onBackToGames, currentUser }) => {
  const [game, setGame] = useState<Chess>(new Chess());
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [possibleMoves, setPossibleMoves] = useState<Square[]>([]);
  const [mode, setMode] = useState<PlayMode>('ai');
  const [aiLevel, setAiLevel] = useState<number>(2);
  const [isAiThinking, setIsAiThinking] = useState<boolean>(false);
  const [gameStatus, setGameStatus] = useState<string>('White to move');
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [capturedWhite, setCapturedWhite] = useState<string[]>([]);
  const [capturedBlack, setCapturedBlack] = useState<string[]>([]);

  // Online Multiplayer State
  const [roomCode, setRoomCode] = useState<string>(() => getSavedChessRoom()?.code || '');
  const [inputCode, setInputCode] = useState<string>('');
  const [myColor, setMyColor] = useState<'w' | 'b'>(() => getSavedChessRoom()?.color || 'w');
  const [isRoomJoined, setIsRoomJoined] = useState<boolean>(() => Boolean(getSavedChessRoom()));
  const [opponentName, setOpponentName] = useState<string>('Waiting for opponent...');
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [friendGames, setFriendGames] = useState<FriendChessGame[]>([]);
  const [friendContacts, setFriendContacts] = useState<Array<{ userId: string; displayName: string }>>([]);
  const [selectedFriendId, setSelectedFriendId] = useState('');
  const [activeFriendGameId, setActiveFriendGameId] = useState('');
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendError, setFriendError] = useState('');
  const [onlineError, setOnlineError] = useState('');
  const pollTimerRef = useRef<any>(null);

  const profile = storageService.getProfile();
  const activeFriendGame = friendGames.find((item) => item.id === activeFriendGameId) || null;

  const refreshFriendGames = async () => {
    if (!currentUser.id || currentUser.id === 'guest') return;
    try {
      const items = await chessMultiplayer.listMyGames(currentUser.id);
      setFriendGames(items);
      if (activeFriendGameId && !items.some((item) => item.id === activeFriendGameId)) setActiveFriendGameId('');
    } catch (error) {
      setFriendError(error instanceof Error ? error.message : 'Could not load friend chess games.');
    }
  };

  useEffect(() => {
    if (mode !== 'friends' || currentUser.id === 'guest') return;
    let mounted = true;
    const load = async () => {
      try {
        const [conversations, games] = await Promise.all([
          messagingService.listConversations(),
          chessMultiplayer.listMyGames(currentUser.id)
        ]);
        if (!mounted) return;
        const contacts = conversations.filter((item) => item.participantId && !item.participantId.includes(','))
          .map((item) => ({ userId: item.participantId, displayName: item.participantName }));
        setFriendContacts(contacts);
        setFriendGames(games);
        setSelectedFriendId((old) => old && contacts.some((contact) => contact.userId === old) ? old : contacts[0]?.userId || '');
      } catch (error) {
        if (mounted) setFriendError(error instanceof Error ? error.message : 'Could not load your friends.');
      }
    };
    void load();
    const unsubscribe = chessMultiplayer.subscribe(currentUser.id, () => { if (mounted) void refreshFriendGames(); });
    const timer = setInterval(() => { if (mounted) void load(); }, 5000);
    return () => { mounted = false; clearInterval(timer); unsubscribe(); };
  }, [mode, currentUser.id]);

  useEffect(() => {
    if (!activeFriendGame || mode !== 'friends') return;
    setMyColor(activeFriendGame.host_id === currentUser.id ? 'w' : 'b');
    const opponentId = activeFriendGame.host_id === currentUser.id ? activeFriendGame.guest_id : activeFriendGame.host_id;
    setOpponentName(friendContacts.find((item) => item.userId === opponentId)?.displayName || 'Friend');
    if (game.fen() !== activeFriendGame.fen) {
      const restored = new Chess(activeFriendGame.fen);
      setGame(restored);
      setSelectedSquare(null);
      setPossibleMoves([]);
      try {
        const historyGame = new Chess();
        if (activeFriendGame.pgn) historyGame.loadPgn(activeFriendGame.pgn);
        setMoveHistory(historyGame.history());
      } catch { setMoveHistory([]); }
      setGameStatus(activeFriendGame.status === 'invited' ? 'Challenge waiting for a response' : restored.isGameOver() ? 'Game finished' : `${restored.turn() === 'w' ? 'White' : 'Black'} to move`);
    }
  }, [activeFriendGame?.id, activeFriendGame?.fen, activeFriendGame?.status, mode, currentUser.id, friendContacts]);

  // Update status messages
  const refreshGameState = (currentChess: Chess) => {
    if (currentChess.isCheckmate()) {
      const winner = currentChess.turn() === 'w' ? 'Black' : 'White';
      setGameStatus(`Checkmate! ${winner} wins.`);
      if ((winner === 'White' && myColor === 'w') || (winner === 'Black' && myColor === 'b')) {
        confetti({ particleCount: 75, spread: 60, origin: { y: 0.6 } });
        profile.stats.chessWins += 1;
        profile.stats.chessRating += 15;
        storageService.saveProfile(profile);
      }
    } else if (currentChess.isDraw()) {
      setGameStatus('Draw by stalemate or repetition.');
    } else if (currentChess.inCheck()) {
      setGameStatus(`Check! ${currentChess.turn() === 'w' ? 'White' : 'Black'} to move.`);
    } else {
      setGameStatus(`${currentChess.turn() === 'w' ? 'White' : 'Black'} to move`);
    }

    setMoveHistory(currentChess.history());
  };

  // Poll online room state
  useEffect(() => {
    if (mode !== 'online_mp' || !isRoomJoined || !roomCode) {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      return;
    }

    const syncRoom = async () => {
      try {
        const res = await apiService.getChessRoom(roomCode);
        if (res && res.room) {
          const r = res.room;
          if (r.guestName && r.guestName !== opponentName) {
            setOpponentName(myColor === 'w' ? r.guestName : r.hostName);
          }

          // If FEN on server changed, update local board
          if (r.fen !== game.fen()) {
            const nextGame = new Chess(r.fen);
            setGame(nextGame);
            refreshGameState(nextGame);
          }
        }
      } catch (e) {
        console.warn('Room sync error:', e);
      }
    };

    syncRoom();
    pollTimerRef.current = setInterval(syncRoom, 800);

    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, [mode, isRoomJoined, roomCode, game.fen(), myColor, opponentName]);

  const handleSquareClick = async (square: Square) => {
    if (isAiThinking || game.isGameOver()) return;
    if (mode === 'friends' && (!activeFriendGame || activeFriendGame.status !== 'active')) return;

    // In online MP mode, you can only move your designated color
    if ((mode === 'online_mp' || mode === 'friends') && game.turn() !== myColor) {
      return;
    }

    if (selectedSquare) {
      if (selectedSquare === square) {
        setSelectedSquare(null);
        setPossibleMoves([]);
        return;
      }

      const previousFen = game.fen();
      try {
        const move = game.move({
          from: selectedSquare,
          to: square,
          promotion: 'q'
        });

        if (move) {
          if (move.captured) {
            if (move.color === 'w') {
              setCapturedBlack((prev) => [...prev, move.captured!]);
            } else {
              setCapturedWhite((prev) => [...prev, move.captured!]);
            }
          }

          setSelectedSquare(null);
          setPossibleMoves([]);
          refreshGameState(game);

          // If online MP, broadcast move to server
          if (mode === 'online_mp') {
            try {
              const saved = await apiService.sendChessMove(roomCode, selectedSquare, square, 'q');
              const authoritative = new Chess(saved.game.fen);
              setGame(authoritative);
              refreshGameState(authoritative);
              setOnlineError('');
            } catch (error) {
              const restored = new Chess(previousFen);
              setGame(restored);
              refreshGameState(restored);
              setOnlineError(error instanceof Error ? error.message : 'Move could not be synchronized.');
            }
          } else if (mode === 'friends' && activeFriendGame?.status === 'active') {
            try {
              await chessMultiplayer.move(activeFriendGame.id, selectedSquare, square, 'q');
              void refreshFriendGames();
            } catch (error) {
              const restored = new Chess(previousFen);
              setGame(restored);
              refreshGameState(restored);
              setFriendError(error instanceof Error ? error.message : 'Move could not be synced.');
            }
          } else if (mode === 'ai' && !game.isGameOver() && game.turn() === 'b') {
            triggerAiMove();
          }
          return;
        }
      } catch (err) {}
    }

    const piece = game.get(square);
    if (piece && piece.color === game.turn()) {
      if ((mode === 'online_mp' || mode === 'friends') && piece.color !== myColor) return;

      setSelectedSquare(square);
      const legalMoves = game.moves({ square, verbose: true });
      setPossibleMoves(legalMoves.map((m) => m.to));
    } else {
      setSelectedSquare(null);
      setPossibleMoves([]);
    }
  };

  const triggerAiMove = () => {
    setIsAiThinking(true);
    setTimeout(() => {
      const bestMove = TacticalChessAI.getBestMove(game, aiLevel);
      if (bestMove) {
        const move = game.move(bestMove);
        if (move && move.captured) {
          setCapturedWhite((prev) => [...prev, move.captured!]);
        }
      }
      setIsAiThinking(false);
      refreshGameState(game);
    }, 450);
  };

  // Online Room Operations
  const handleCreateRoom = async () => {
    setOnlineError('');
    try {
      const res = await apiService.createChessRoom(profile.id, `${profile.displayName} (White)`);
      if (res?.room) {
        setRoomCode(res.room.code);
        setMyColor('w');
        setIsRoomJoined(true);
        localStorage.setItem('nexora_online_chess_room', JSON.stringify({ code: res.room.code, color: 'w' }));
        setOpponentName('Waiting for opponent to join...');
        restartGame();
      }
    } catch (error) { setOnlineError(error instanceof Error ? error.message : 'Chess room could not be created.'); }
  };

  const handleJoinRoom = async (codeToJoin: string) => {
    const code = (codeToJoin || inputCode).trim().toUpperCase();
    if (!code) return;
    setOnlineError('');
    try {
      const res = await apiService.joinChessRoom(code, profile.id, `${profile.displayName} (Black)`);
      if (res?.room) {
        setRoomCode(res.room.code);
        setMyColor('b');
        setIsRoomJoined(true);
        localStorage.setItem('nexora_online_chess_room', JSON.stringify({ code: res.room.code, color: 'b' }));
        setOpponentName(res.room.hostName || 'White Host');
        const g = new Chess(res.room.fen);
        setGame(g);
        refreshGameState(g);
      }
    } catch (error) { setOnlineError(error instanceof Error ? error.message : 'Chess room could not be joined.'); }
  };

  const challengeFriend = async () => {
    if (!selectedFriendId) return;
    setFriendBusy(true); setFriendError('');
    try {
      const created = await chessMultiplayer.invite(selectedFriendId);
      setFriendGames((items) => [created, ...items.filter((item) => item.id !== created.id)]);
      setActiveFriendGameId(created.id);
      setMyColor('w');
      setGame(new Chess());
      setGameStatus('Challenge sent. Waiting for your friend to accept.');
    } catch (error) { setFriendError(error instanceof Error ? error.message : 'Could not send chess challenge.'); }
    finally { setFriendBusy(false); }
  };

  const respondToChallenge = async (item: FriendChessGame, accept: boolean) => {
    setFriendBusy(true); setFriendError('');
    try {
      await chessMultiplayer.update(item.id, { status: accept ? 'active' : 'declined' });
      if (accept) setActiveFriendGameId(item.id);
      await refreshFriendGames();
    } catch (error) { setFriendError(error instanceof Error ? error.message : 'Could not update the challenge.'); }
    finally { setFriendBusy(false); }
  };

  const copyRoomCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const restartGame = () => {
    const newG = new Chess();
    setGame(newG);
    setSelectedSquare(null);
    setPossibleMoves([]);
    setIsAiThinking(false);
    setCapturedWhite([]);
    setCapturedBlack([]);
    refreshGameState(newG);
  };

  const undoMove = () => {
    if (game.history().length === 0 || isAiThinking || mode === 'online_mp') return;
    if (mode === 'ai') {
      game.undo();
      game.undo();
    } else {
      game.undo();
    }
    setSelectedSquare(null);
    setPossibleMoves([]);
    refreshGameState(game);
  };

  const getPieceSymbol = (type: string, color: string) => {
    const symbols: Record<string, Record<string, string>> = {
      w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
      b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
    };
    return symbols[color]?.[type] || '';
  };

  const board = game.board();

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-sm">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-800 gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-cyan-500/10 text-cyan-400 rounded-lg">
            <Swords className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-100 text-base">Nexora Chess Arena</h3>
            <p className="text-xs text-slate-400">Play against Tactical AI or duel friends across multiplayer rooms</p>
          </div>
        </div>

        {/* Mode Selector */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => { setMode('ai'); restartGame(); }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'ai' ? 'bg-cyan-500 text-slate-950 font-bold' : 'bg-slate-950 border border-slate-800 text-slate-400'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Play AI</span>
          </button>
          <button
            onClick={() => { setMode('online_mp'); }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'online_mp' ? 'bg-indigo-600 text-white font-bold' : 'bg-slate-950 border border-slate-800 text-slate-400'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Online MP</span>
          </button>
          <button
            onClick={() => { setMode('local_2p'); restartGame(); }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors ${
              mode === 'local_2p' ? 'bg-cyan-500 text-slate-950 font-bold' : 'bg-slate-950 border border-slate-800 text-slate-400'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Local 2P</span>
          </button>
          <button
            onClick={() => { setMode('friends'); setFriendError(''); }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors ${mode === 'friends' ? 'bg-violet-500 text-white font-bold' : 'bg-slate-950 border border-slate-800 text-slate-400'}`}
          >
            <Users className="w-3.5 h-3.5" /><span>Friends</span>
          </button>
        </div>
      </div>

      {mode === 'friends' && <section className="my-4 grid gap-4 lg:grid-cols-[1.05fr_1fr]">
        <div className="rounded-2xl border border-violet-400/20 bg-gradient-to-br from-violet-950/60 to-slate-950 p-4">
          <div className="mb-3 flex items-center gap-2"><Swords className="h-4 w-4 text-violet-300"/><h4 className="font-bold text-white">Challenge a friend</h4></div>
          {currentUser.id === 'guest' ? <p className="text-sm text-amber-200">Sign in to send saved chess challenges.</p> : friendContacts.length ? <div className="flex flex-wrap gap-2">
            <select value={selectedFriendId} onChange={(event) => setSelectedFriendId(event.target.value)} className="min-w-48 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white">
              {friendContacts.map((contact) => <option key={contact.userId} value={contact.userId}>{contact.displayName}</option>)}
            </select>
            <button type="button" disabled={!selectedFriendId || friendBusy} onClick={() => void challengeFriend()} className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><UserPlus className="h-4 w-4"/>Challenge</button>
          </div> : <p className="text-sm text-slate-400">Start a direct conversation in Messages first. Your chat contacts will appear here.</p>}
          {friendError && <p role="alert" className="mt-3 rounded-lg border border-rose-500/30 bg-rose-950/40 p-2 text-xs text-rose-200">{friendError}</p>}
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2"><Mail className="h-4 w-4 text-cyan-300"/><h4 className="font-bold text-white">Challenges & matches</h4></div><button onClick={() => void refreshFriendGames()} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800" title="Refresh"><RefreshCw className="h-4 w-4"/></button></div>
          <div className="max-h-44 space-y-2 overflow-y-auto">
            {friendGames.length ? friendGames.map((item) => {
              const incoming = item.guest_id === currentUser.id && item.status === 'invited';
              const friendId = item.host_id === currentUser.id ? item.guest_id : item.host_id;
              const name = friendContacts.find((contact) => contact.userId === friendId)?.displayName || 'Friend';
              return <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <button type="button" onClick={() => setActiveFriendGameId(item.id)} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold text-white">{incoming ? `${name} challenged you` : item.host_id === currentUser.id ? `Challenge to ${name}` : `Match with ${name}`}</span><span className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400"><Clock3 className="h-3 w-3"/>{item.status === 'invited' ? incoming ? 'Your move: accept or decline' : 'Waiting for response' : item.status === 'active' ? 'Live match' : item.status === 'finished' ? 'Finished' : 'Declined'}</span></button>
                {incoming && <><button type="button" disabled={friendBusy} onClick={() => void respondToChallenge(item, true)} className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-bold text-slate-950">Accept</button><button type="button" disabled={friendBusy} onClick={() => void respondToChallenge(item, false)} className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300">Decline</button></>}
              </div>;
            }) : <p className="py-4 text-center text-sm text-slate-500">No chess challenges yet.</p>}
          </div>
        </div>
      </section>}

      {/* Online Multiplayer Lobby Strip */}
      {mode === 'online_mp' && (
        <div className="my-4 p-4 bg-slate-950/80 border border-indigo-500/30 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-300">Room Code:</span>
            <span className="font-mono font-bold text-cyan-400 text-sm bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
              {roomCode}
            </span>
            <button
              onClick={copyRoomCode}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
              title="Copy Room Code"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <span className="text-slate-400 ml-2">
              (You: <strong className={myColor === 'w' ? 'text-white' : 'text-cyan-400'}>{myColor === 'w' ? 'White' : 'Black'}</strong>)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Enter Room Code..."
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              className="bg-slate-900 border border-slate-800 rounded px-2.5 py-1 text-xs text-white uppercase font-mono w-32"
            />
            <button
              onClick={() => handleJoinRoom(inputCode)}
              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded cursor-pointer"
            >
              Join Room
            </button>
            <button
              onClick={handleCreateRoom}
              className="px-3 py-1 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded cursor-pointer"
            >
              New Room
            </button>
          </div>
          {onlineError && <p role="alert" className="basis-full rounded-lg border border-rose-500/30 bg-rose-950/40 p-2 text-xs text-rose-200">{onlineError}</p>}
        </div>
      )}

      {/* Main Chess Area */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Left: 8x8 Board Container */}
        <div className="lg:col-span-8 flex flex-col items-center">
          
          {/* Top Player Info */}
          <div className="w-full max-w-[480px] flex items-center justify-between py-2 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-slate-900 border border-slate-600 inline-block" />
              <span className="font-semibold">
                {mode === 'ai' ? `Tactical AI (Depth ${aiLevel})` : mode === 'online_mp' ? opponentName : 'Player 2 (Black)'}
              </span>
            </div>
            <div className="flex items-center gap-1 text-sm font-mono">
              {capturedWhite.map((p, i) => (
                <span key={i} className="text-slate-200">{getPieceSymbol(p, 'w')}</span>
              ))}
            </div>
          </div>

          {/* 8x8 Chess Grid */}
          <div className="w-full max-w-[480px] aspect-square rounded-xl overflow-hidden border-2 border-slate-700 shadow-2xl grid grid-rows-8 bg-slate-950">
            {board.map((row, rIdx) => (
              <div key={rIdx} className="grid grid-cols-8">
                {row.map((cell, cIdx) => {
                  const squareName = `${String.fromCharCode(97 + cIdx)}${8 - rIdx}` as Square;
                  const isDark = (rIdx + cIdx) % 2 === 1;
                  const isSelected = selectedSquare === squareName;
                  const isLegalTarget = possibleMoves.includes(squareName);

                  return (
                    <div
                      key={squareName}
                      onClick={() => handleSquareClick(squareName)}
                      className={`relative flex items-center justify-center cursor-pointer select-none transition-colors ${
                        isSelected
                          ? 'bg-amber-400/80 text-slate-950'
                          : isLegalTarget
                          ? isDark ? 'bg-cyan-900/60' : 'bg-cyan-700/60'
                          : isDark
                          ? 'bg-slate-800'
                          : 'bg-slate-200'
                      }`}
                    >
                      {isLegalTarget && !cell && (
                        <div className="w-3.5 h-3.5 rounded-full bg-cyan-400/80 shadow-sm" />
                      )}

                      {cell && (
                        <span
                          className={`text-3xl md:text-4xl drop-shadow-sm font-sans ${
                            cell.color === 'w'
                              ? 'text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.8)]'
                              : 'text-slate-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.4)]'
                          }`}
                        >
                          {getPieceSymbol(cell.type, cell.color)}
                        </span>
                      )}

                      {cIdx === 0 && (
                        <span className="absolute top-0.5 left-1 text-[9px] font-mono opacity-50">
                          {8 - rIdx}
                        </span>
                      )}
                      {rIdx === 7 && (
                        <span className="absolute bottom-0.5 right-1 text-[9px] font-mono opacity-50">
                          {String.fromCharCode(97 + cIdx)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Bottom Player Info */}
          <div className="w-full max-w-[480px] flex items-center justify-between py-2 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-white inline-block" />
              <span className="font-semibold">
                {profile.displayName} {mode === 'online_mp' ? `(${myColor === 'w' ? 'White' : 'Black'})` : '(White)'}
              </span>
            </div>
            <div className="flex items-center gap-1 text-sm font-mono">
              {capturedBlack.map((p, i) => (
                <span key={i} className="text-slate-200">{getPieceSymbol(p, 'b')}</span>
              ))}
            </div>
          </div>

        </div>

        {/* Right: Engine / Room Controls & Move History */}
        <div className="lg:col-span-4 space-y-4">
          
          {/* Status Box */}
          <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">Match Status</span>
              {isAiThinking && (
                <span className="text-[11px] text-cyan-400 flex items-center gap-1 animate-pulse">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>AI calculating...</span>
                </span>
              )}
            </div>
            <div className="text-base font-bold text-white">{gameStatus}</div>
            {mode === 'online_mp' && (
              <div className="text-xs font-mono pt-1 text-cyan-400">
                {game.turn() === myColor ? '⚡ Your Turn to Move' : '⏳ Opponent is Thinking...'}
              </div>
            )}
          </div>

          {/* AI Difficulty Selector */}
          {mode === 'ai' && (
            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-1.5">
              <span className="text-xs text-slate-400 block font-medium">Engine Difficulty:</span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { level: 1, label: 'Casual' },
                  { level: 2, label: 'Club (1200)' },
                  { level: 3, label: 'Tactical (1500)' }
                ].map((d) => (
                  <button
                    key={d.level}
                    onClick={() => setAiLevel(d.level)}
                    className={`py-1 rounded text-xs font-semibold cursor-pointer transition-colors ${
                      aiLevel === d.level
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Move History Table */}
          <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl">
            <span className="text-xs font-semibold text-slate-400 block mb-2">Move History (PGN)</span>
            <div className="max-h-48 overflow-y-auto font-mono text-xs text-slate-300 divide-y divide-slate-800/60 pr-1">
              {moveHistory.length > 0 ? (
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {moveHistory.map((m, idx) => (
                    <div key={idx} className="tabular-nums">
                      {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : ''}
                      <span className={idx % 2 === 0 ? 'text-cyan-300' : 'text-slate-300'}>{m}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-slate-400 text-center py-4">No moves yet. White to move.</div>
              )}
            </div>
          </div>

          {/* Game Controls */}
          <div className="flex items-center gap-3">
            {mode !== 'online_mp' && mode !== 'friends' && (
              <button
                onClick={undoMove}
                disabled={isAiThinking || moveHistory.length === 0}
                className="flex-1 py-2 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded-xl text-xs font-semibold text-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
            )}
            {mode !== 'friends' && <button
              onClick={restartGame}
              className="flex-1 py-2 bg-slate-950 hover:bg-slate-850 border border-slate-800 rounded-xl text-xs font-semibold text-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Board</span>
            </button>}
          </div>

        </div>

      </div>

    </div>
  );
};
