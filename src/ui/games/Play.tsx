// The games (v1.75.0, owner-requested: real-time games as the focal point of the app). Four ways to practise a verse with the
// knight, all against the clock and each a different kind of recall: Hold the Gate (first letters, Gate.tsx), Goblin Burrows (the
// next word, popping up, Burrows.tsx), Dragon Duel (the next word, chosen under fire) and Bridge Run (word order), here. v1.78.0
// retired Arrow Volley, Sword Dance and Parry as too close to these. The rules are in core/games.ts, gate.ts and burrows.ts. A game WON within the pile's mistake allowance is recorded with the same `completeReview` every review type
// uses, so the schedule, streak and coins follow their usual rules; a game lost, or won with too many slips, saves nothing.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { currentLook, sceneUrl, type Look } from '../../core/avatar.ts';
import { BRIDGE_FALL_BACK, BRIDGE_FALL_REST_MS, BRIDGE_HEARTS, BRIDGE_PLANK_MS, BRIDGE_START_MS, DUEL_HEARTS, GAMES, INTRO_MS, starBonus, bestKey, duelChargeMs, gameCounts, runGames, duelRight, duelRounds, isComboTier, plankFits, planks, points, recordBest, bank, stars, totalStars, verseStars, type GameId, type Plank } from '../../core/games.ts';
import { mistakesAllowed } from '../../core/quiz.ts';
import { formatRef } from '../../core/reference.ts';
import { gapAfter, joinWords } from '../../core/text.ts';
import { liveVerses, verseStatus } from '../../core/schedule.ts';
import { buildTodayQueue, todayOrder } from '../../core/today.ts';
import { addToTally, campaignPick, emptyTally, nextGame, type CampaignStep, type CampaignTally } from '../../core/campaign.ts';
import type { LevelUp, Settings, Verse } from '../../core/types.ts';
import { back, navigate } from '../../router.ts';
import { completeReview, getState, updateSettings, useApp } from '../../store.ts';
import { feedback } from '../../services/feedback.ts';
import { AvatarFigure, type KnightPose } from '../AvatarFigure.tsx';
import { CoinCount } from '../CoinCount.tsx';
import { Coin, Confetti, Icon, PILE_INFO } from '../common.tsx';
import { Dock } from '../modes/shared.tsx';
import { EmptyState } from '../primitives.tsx';
import { Dragon, Hearts, Pic, Sprite, Stars, stripUrl, useTicker, type DragonState } from './sprites.tsx';
import { Burrows } from './Burrows.tsx';
import { Gate } from './Gate.tsx';
import { DUST, flyWord, Fx, gapIn, keepInView, pointIn, punch, shake, slashWave, SPARKS, type FxHandle, useHitStop } from './juice.tsx';
import type { GameProps, Outcome } from './types.ts';

/** The scene behind a game: the knight's own background, as wide as the stage. */
function useBackdrop(): { look: Look; style?: Record<string, string> } {
  const { data } = useApp();
  const look = currentLook(data);
  const url = sceneUrl(look.scene);
  return { look, style: url ? { backgroundImage: `url(${import.meta.env.BASE_URL}${url.replace(/^\//, '')})` } : undefined };
}

type Recorded = { counted: boolean; levelUps: LevelUp[]; seeds: number; base: number; multiplier: number };

// ---------------------------------------------------------------- one game on one verse

export function Play({ game, verseId }: { game: string; verseId: string }) {
  const { data } = useApp();
  const { look, style } = useBackdrop();
  const verse = liveVerses(data).find((v) => v.id === verseId);
  const info = GAMES.find((g) => g.id === game);
  const [round, setRound] = useState(1); // "Play again" starts a fresh, differently mixed game
  const [done, setDone] = useState<Outcome | null>(null);
  const [readyFor, setReadyFor] = useState(''); // the game and verse the intro has been shown for ("Play again" skips it)
  const introKey = `${game}:${verseId}`;
  if (!verse || !info) {
    return (
      <div class="review">
        <div class="verse-area center stack pt-6">
          <h2 class="headline">That game isn’t here</h2>
          <button class="btn primary" onClick={() => navigate('/play', true)}>
            Back to the games
          </button>
        </div>
      </div>
    );
  }
  const other = GAMES[(GAMES.indexOf(info) + 1) % GAMES.length];
  const again = () => (setDone(null), setRound((r) => r + 1));
  const props = { verse, seed: round, look, backdrop: style, onDone: setDone };
  return (
    <div class="review game" data-testid="game" data-game={info.id}>
      <div class="review-head">
        <button class="icon-btn" aria-label="Close the game" onClick={() => back('/play')} data-testid="game-close">
          <Icon name="close" />
        </button>
        <div class="title">
          <span class="game-name">
            {info.name}
            <ThreeStarsTag verse={verse} />
          </span>
          <strong class="game-ref" data-testid="game-ref">
            {formatRef(verse)}
          </strong>
        </div>
        <span style={{ width: '44px' }} />
      </div>
      {readyFor !== introKey ? (
        <Intro key={introKey} verse={verse} game={info.id} onStart={() => setReadyFor(introKey)} />
      ) : done ? (
        <Finish key={`f${round}`} game={info.id} verse={verse} outcome={done} onAgain={again} onSwap={() => navigate(`/play/${other.id}/${verse.id}`, true)} otherName={other.name} />
      ) : info.id === 'gate' ? (
        <Gate key={round} {...props} />
      ) : info.id === 'burrows' ? (
        <Burrows key={round} {...props} />
      ) : info.id === 'duel' ? (
        <Duel key={round} {...props} />
      ) : (
        <Bridge key={round} {...props} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- a run through everything due today, a random game each

/**
 * "Play today's reviews" (v1.79.0, owner-requested): the same verses, in the same order, as Today's own review session
 * (`buildTodayQueue`, fixed when the run starts), each in a random game. Each win counts as that verse's review, like any game.
 */
export function PlayRun() {
  const { data, settings } = useApp();
  const { look, style } = useBackdrop();
  const [queue] = useState(() => todayOrder(data, Date.now(), settings.shuffle ? Math.random : undefined)); // the same order as Today's review
  const [games] = useState(() => runGames(queue.length));
  const [idx, setIdx] = useState(0);
  const [round, setRound] = useState(1);
  const [done, setDone] = useState<Outcome | null>(null);
  const [readyAt, setReadyAt] = useState(-1); // the verse in the run the intro has been shown for
  const [tally, setTally] = useState({ played: 0, counted: 0, stars: 0, seeds: 0, base: 0, multiplier: 1 });
  const verse = liveVerses(data).find((v) => v.id === queue[idx]);
  const close = () => back('/play');

  if (!queue.length || idx >= queue.length || !verse) {
    const finished = queue.length > 0 && idx >= queue.length;
    return (
      <div class="review game" data-testid="run-summary">
        <div class="review-head">
          <button class="icon-btn" aria-label="Close" onClick={close} data-testid="game-close">
            <Icon name="close" />
          </button>
        </div>
        <div class="verse-area center stack pt-6">
          {finished ? (
            <>
              <Confetti count={30} />
              <h2 class="headline">Every verse played</h2>
              <p class="muted" style={{ margin: 0 }} data-testid="run-tally">
                {tally.played} verse{tally.played === 1 ? '' : 's'} played · {tally.counted} counted · {tally.stars} star{tally.stars === 1 ? '' : 's'}
              </p>
              {tally.seeds > 0 && settings.avatarOn && <CoinCount base={tally.base} total={tally.seeds} multiplier={tally.multiplier} testid="run-seeds" />}
            </>
          ) : (
            <h2 class="headline">Nothing is due right now</h2>
          )}
          <button class="btn primary" onClick={() => navigate('/', true)} data-testid="run-done">
            Back home
          </button>
        </div>
      </div>
    );
  }

  const game = games[idx];
  const info = GAMES.find((g) => g.id === game)!;
  const last = idx + 1 >= queue.length;
  const props = { verse, seed: round + idx * 31, look, backdrop: style, onDone: setDone };
  const run: RunStep = {
    nextLabel: last ? 'Finish' : `Next verse: ${GAMES.find((g) => g.id === games[idx + 1])!.name}`,
    onNext: () => {
      setDone(null);
      setRound(1);
      setIdx(idx + 1);
    },
    onRecorded: (rec, outcome) =>
      setTally((t) => ({
        played: t.played + 1,
        counted: t.counted + (rec?.counted ? 1 : 0),
        stars: t.stars + (outcome.won ? stars(outcome.slips) : 0),
        seeds: t.seeds + (rec?.seeds ?? 0),
        base: t.base + (rec?.base ?? 0),
        multiplier: Math.max(t.multiplier, rec?.multiplier ?? 1),
      })),
  };
  return (
    <div class="review game" data-testid="game" data-game={game} data-run={`${idx + 1}/${queue.length}`}>
      <div class="review-head">
        <button class="icon-btn" aria-label="Close the games" onClick={close} data-testid="game-close">
          <Icon name="close" />
        </button>
        <div class="title">
          <span class="game-name">
            {info.name} · {idx + 1} of {queue.length}
            <ThreeStarsTag verse={verse} />
          </span>
          <strong class="game-ref" data-testid="game-ref">
            {formatRef(verse)}
          </strong>
        </div>
        <span style={{ width: '44px' }} />
      </div>
      <div class="review-progress" aria-hidden="true">
        <i style={{ width: `${(idx / queue.length) * 100}%` }} />
      </div>
      {readyAt !== idx ? (
        <Intro key={`i${idx}`} verse={verse} game={game} step={`Verse ${idx + 1} of ${queue.length}`} onStart={() => setReadyAt(idx)} />
      ) : done ? (
        <Finish key={`f${idx}-${round}`} game={game} verse={verse} outcome={done} onAgain={() => (setDone(null), setRound((r) => r + 1))} onSwap={() => {}} otherName="" run={run} />
      ) : game === 'gate' ? (
        <Gate key={`${idx}-${round}`} {...props} />
      ) : game === 'burrows' ? (
        <Burrows key={`${idx}-${round}`} {...props} />
      ) : game === 'duel' ? (
        <Duel key={`${idx}-${round}`} {...props} />
      ) : (
        <Bridge key={`${idx}-${round}`} {...props} />
      )}
    </div>
  );
}

/**
 * Before each game (v1.81.0, owner-requested "a slight pause before each game so that they know what verse they are doing"):
 * the verse's reference, large, with its topic and the game's one-line rule, for `INTRO_MS`; the game itself is not mounted
 * yet, so no clock runs. A tap anywhere, Enter or Space, or the Start button begins at once.
 */
function Intro({ verse, game, step, onStart }: { verse: Verse; game: GameId; step?: string; onStart: () => void }) {
  const info = GAMES.find((g) => g.id === game)!;
  const go = useRef(onStart);
  go.current = onStart;
  useEffect(() => {
    const t = setTimeout(() => go.current(), INTRO_MS);
    const key = (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go.current());
    addEventListener('keydown', key);
    return () => (clearTimeout(t), removeEventListener('keydown', key));
  }, []);
  return (
    <>
      <div class="verse-area game-intro" onPointerDown={() => go.current()} data-testid="game-intro" role="status" aria-live="polite">
        <span class="intro-step">{step ?? 'Get ready'}</span>
        <h2 class="intro-ref" data-testid="intro-ref">
          {formatRef(verse)}
        </h2>
        {verse.topic && <p class="intro-topic">{verse.topic}</p>}
        <p class="intro-how">
          <b>{info.name}.</b> {info.blurb}
        </p>
        <CleanRule verse={verse} />
        <div class="intro-bar" aria-hidden="true">
          <i style={{ animationDuration: `${INTRO_MS}ms` }} />
        </div>
      </div>
      <Dock>
        <button class="btn primary block" onClick={() => go.current()} data-testid="intro-start">
          Start
        </button>
      </Dock>
    </>
  );
}

// ---------------------------------------------------------------- campaign: game after game until you stop

/**
 * Campaign mode (v1.82.0, owner-requested): the verses that are due first, then any verse at random, each in a random game, one
 * after another. A win sends the knight running on to the next verse straight away; before each one the next verse shows (and you
 * can stop there); a loss offers another go or the next verse. Every win is saved as it happens (so closing the app loses nothing),
 * but the coins are paid out together when you stop: a pot that grows on the way, and one slot-machine count at the end.
 */
export function Campaign() {
  const { data, settings } = useApp();
  const { look, style } = useBackdrop();
  const extra = useRef<string[]>([]); // the round of extra practice, once nothing else is due
  const pick = (last: string | null, prevGame: GameId | null) => {
    const { data: d, settings: st } = getState(); // read fresh: a win just saved changes what is due
    const due = todayOrder(d, Date.now(), st.shuffle ? Math.random : undefined); // the same order as Today's review
    const r = campaignPick(due, liveVerses(d).map((v) => v.id), last, extra.current, Math.random);
    extra.current = r.extra;
    return r.verseId ? { verseId: r.verseId, game: nextGame(prevGame, Math.random) } : null;
  };
  const [cur, setCur] = useState<(CampaignStep & { n: number }) | null>(() => {
    const first = pick(null, null);
    return first && { ...first, n: 1 };
  });
  const [phase, setPhase] = useState<'intro' | 'play' | 'lost' | 'done'>('intro');
  const [tally, setTally] = useState<CampaignTally>(emptyTally);
  const [last, setLast] = useState<{ ref: string; stars: number; counted: boolean } | null>(null);
  const verse = cur ? liveVerses(data).find((v) => v.id === cur.verseId) : undefined;

  const onward = () => {
    if (!cur) return;
    const next = pick(cur.verseId, cur.game);
    setCur(next && { ...next, n: cur.n + 1 });
    setPhase('intro');
  };
  const stop = () => (tally.played ? setPhase('done') : back('/play'));
  const done = (outcome: Outcome) => {
    if (!cur || !verse) return;
    const r = saveGame(cur.game, verse, outcome, settings.gameBest ?? {});
    const n = outcome.won ? stars(outcome.slips) : 0;
    setTally((t) => addToTally(t, { won: outcome.won, stars: n, score: outcome.score }, r.rec));
    if (outcome.won) {
      setLast({ ref: formatRef(verse), stars: n, counted: !!r.rec?.counted });
      onward(); // he runs straight on to the next verse
    } else setPhase('lost');
  };

  if (phase === 'done' || !cur || !verse) {
    return (
      <div class="review game" data-testid="campaign-end">
        <div class="review-head">
          <button class="icon-btn" aria-label="Close" onClick={() => back('/play')} data-testid="game-close">
            <Icon name="close" />
          </button>
        </div>
        <div class="verse-area center stack pt-6">
          {tally.won > 0 && <Confetti count={Math.min(60, 10 + tally.stars * 4)} />}
          <h2 class="headline">{tally.played ? 'Campaign over' : 'Add a verse to play with'}</h2>
          {tally.played > 0 && (
            <>
              <p class="muted" style={{ margin: 0 }} data-testid="campaign-tally">
                {tally.won} of {tally.played} won · {tally.counted} counted · {tally.stars} star{tally.stars === 1 ? '' : 's'}
              </p>
              <div class="final-score">
                <span class="muted small">Score</span>
                <b>{tally.score}</b>
              </div>
              {tally.seeds > 0 && settings.avatarOn && <CoinCount base={tally.base} total={tally.seeds} multiplier={tally.multiplier} testid="campaign-seeds" why="your bonuses" />}
            </>
          )}
        </div>
        <Dock>
          <button class="btn primary block" onClick={() => navigate('/play', true)} data-testid="campaign-done">
            Back to Play
          </button>
        </Dock>
      </div>
    );
  }

  const info = GAMES.find((g) => g.id === cur.game)!;
  const props = { verse, seed: cur.n * 17 + 3, look, backdrop: style, onDone: done };
  return (
    <div class="review game" data-testid="game" data-game={cur.game} data-campaign={cur.n}>
      <div class="review-head">
        <button class="icon-btn" aria-label="Stop the campaign" onClick={stop} data-testid="game-close">
          <Icon name="close" />
        </button>
        <div class="title">
          <span class="game-name">
            Campaign · {info.name}
            <ThreeStarsTag verse={verse} />
          </span>
          <strong class="game-ref" data-testid="game-ref">
            {formatRef(verse)}
          </strong>
        </div>
        <span class="campaign-pot" data-testid="campaign-pot" title="Coins in the pot, paid out when you stop">
          {settings.avatarOn ? (
            <>
              {tally.seeds} <Coin />
            </>
          ) : (
            <>{tally.stars}★</>
          )}
        </span>
      </div>
      {phase === 'intro' ? (
        <CampaignIntro key={`i${cur.n}`} verse={verse} game={cur.game} look={look} backdrop={style} last={last} onStart={() => setPhase('play')} onStop={stop} />
      ) : phase === 'lost' ? (
        <>
          <div class="verse-area center stack" data-testid="campaign-lost">
            <h2 class="headline">{WORDS[cur.game].lost}</h2>
            <p class="verse-text measure-sm" style={{ margin: '0 auto' }}>
              {verse.text}
            </p>
          </div>
          <Dock>
            <div class="stack">
              <button class="btn primary block" onClick={() => (setCur({ ...cur, n: cur.n + 1 }), setPhase('play'))} data-testid="campaign-retry">
                Try again
              </button>
              <div class="row gap-2">
                <button class="btn block" onClick={() => (setLast(null), onward())} data-testid="campaign-next">
                  Next verse
                </button>
                <button class="btn block" onClick={stop} data-testid="campaign-stop">
                  Stop here
                </button>
              </div>
            </div>
          </Dock>
        </>
      ) : cur.game === 'gate' ? (
        <Gate key={cur.n} {...props} />
      ) : cur.game === 'burrows' ? (
        <Burrows key={cur.n} {...props} />
      ) : cur.game === 'duel' ? (
        <Duel key={cur.n} {...props} />
      ) : (
        <Bridge key={cur.n} {...props} />
      )}
    </div>
  );
}

/** Between verses in a campaign: the knight runs across from the left and off to the right while the next verse shows. */
function CampaignIntro({ verse, game, look, backdrop, last, onStart, onStop }: { verse: Verse; game: GameId; look: Look; backdrop?: Record<string, string>; last: { ref: string; stars: number; counted: boolean } | null; onStart: () => void; onStop: () => void }) {
  const info = GAMES.find((g) => g.id === game)!;
  const go = useRef(onStart);
  go.current = onStart;
  useEffect(() => {
    const t = setTimeout(() => go.current(), INTRO_MS);
    const key = (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go.current());
    addEventListener('keydown', key);
    return () => (clearTimeout(t), removeEventListener('keydown', key));
  }, []);
  return (
    <>
      <div class="verse-area stack campaign-intro" data-testid="game-intro">
        <div class="game-stage march-stage" style={backdrop} aria-hidden="true">
          <div class="game-ground" />
          <div class="march-knight" style={{ animationDuration: `${INTRO_MS}ms` }}>
            <AvatarFigure look={look} size={110} bare pose="walk" />
          </div>
        </div>
        {last && (
          <p class="campaign-last" data-testid="campaign-last">
            {last.ref} <BestStars n={last.stars} /> {last.counted ? '· counted' : ''}
          </p>
        )}
        <div class="game-intro" onPointerDown={() => go.current()} role="status" aria-live="polite">
          <span class="intro-step">Next verse</span>
          <h2 class="intro-ref" data-testid="intro-ref">
            {formatRef(verse)}
          </h2>
          {verse.topic && <p class="intro-topic">{verse.topic}</p>}
          <p class="intro-how">
            <b>{info.name}.</b> {info.blurb}
          </p>
          <CleanRule verse={verse} />
          <div class="intro-bar" aria-hidden="true">
            <i style={{ animationDuration: `${INTRO_MS}ms` }} />
          </div>
        </div>
      </div>
      <Dock>
        <div class="row gap-2">
          <button class="btn block" onClick={onStop} data-testid="campaign-stop">
            Stop here
          </button>
          <button class="btn primary block" onClick={() => go.current()} data-testid="intro-start">
            Start
          </button>
        </div>
      </Dock>
    </>
  );
}

/**
 * Weekly, Monthly and Yearly verses only count as their review with a clean win, three stars (v1.84.0, owner-requested "make it
 * clearer that only a 3 star works for weekly"): said before the game, beside the game's name all through it, and on the result.
 */
function CleanRule({ verse }: { verse: Verse }) {
  if (mistakesAllowed(verse.pile) > 0) return null;
  return (
    <p class="intro-rule" data-testid="intro-rule">
      <Icon name="star" fill />
      <span>
        {PILE_INFO[verse.pile].label} verse: only a <b>three-star</b> win, with no slips, counts as its review.
      </span>
    </p>
  );
}
function ThreeStarsTag({ verse }: { verse: Verse }) {
  if (mistakesAllowed(verse.pile) > 0) return null;
  return (
    <span class="three-star-tag" data-testid="three-star-tag">
      {' '}
      · 3 stars to count
    </span>
  );
}

const WORDS: Record<GameId, { won: string; lost: string }> = {
  gate: { won: 'The gate holds', lost: 'The goblins broke through' },
  burrows: { won: 'Every goblin bonked', lost: 'The goblins got away' },
  duel: { won: 'The dragon is beaten', lost: 'The dragon holds the gate' },
  bridge: { won: 'Safely across', lost: 'Into the river' },
};

/** The result. A win within the pile's mistake allowance is recorded here, once, like any other review. */
/** In a run of today's reviews the result moves on to the next verse (and its game) instead of offering a swap. */
interface RunStep {
  onNext: () => void;
  nextLabel: string;
  onRecorded: (rec: Recorded | null, outcome: Outcome) => void;
}

/**
 * Keep a finished game: a win within the pile's allowance is recorded as the verse's review (three stars double its coins), the
 * personal best is kept on this device, and the win or loss sounds. Used by the result screen and by campaign mode.
 */
function saveGame(game: GameId, verse: Verse, outcome: Outcome, table: NonNullable<Settings['gameBest']>) {
  const n = outcome.won ? stars(outcome.slips) : 0;
  const rec: Recorded | null = gameCounts(verse.pile, outcome.won, outcome.slips) ? completeReview(verse.id, starBonus(n)) : null;
  const key = bestKey(game, verse.id);
  const r = recordBest(table, key, { won: outcome.won, stars: n, score: outcome.score });
  if (r.table !== table) updateSettings({ gameBest: r.table });
  if (outcome.won) {
    feedback.game('win');
    for (let i = 1; i <= n; i++) setTimeout(() => feedback.game('star', i), 300 + 150 * i);
  } else feedback.game('loss');
  return { rec, best: { newScore: r.newScore, newStars: r.newStars, prior: table[key]?.score ?? 0 } };
}

function Finish({ game, verse, outcome, onAgain, onSwap, otherName, run }: { game: GameId; verse: Verse; outcome: Outcome; onAgain: () => void; onSwap: () => void; otherName: string; run?: RunStep }) {
  const { data, settings } = useApp();
  const clean = outcome.slips <= mistakesAllowed(verse.pile);
  const [rec, setRec] = useState<Recorded | null>(null);
  const once = useRef(false);
  const [best, setBest] = useState<{ newScore: boolean; newStars: boolean; prior: number }>({ newScore: false, newStars: false, prior: 0 });
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const r = saveGame(game, verse, outcome, settings.gameBest ?? {});
    setRec(r.rec);
    run?.onRecorded(r.rec, outcome);
    setBest(r.best);
  }, []);
  const now = Date.now();
  const nextId = buildTodayQueue(data, now).find((id) => id !== verse.id);
  const n = outcome.won ? stars(outcome.slips) : 0;
  const boost = rec?.counted && rec.seeds > 0 ? starBonus(n) : 1;
  const streaky = rec ? Math.round((rec.multiplier / boost) * 100) / 100 > 1 : false;
  const body = !outcome.won
    ? 'It got the better of you this time. Read the verse once more and have another go.'
    : !clean
      ? `You won, with ${outcome.slips} slip${outcome.slips === 1 ? '' : 's'}. ${PILE_INFO[verse.pile].label} verses only count as the review with three stars, which means no slips. Go again?`
      : rec
        ? rec.levelUps.length
          ? `That counted as its review, and it moved up to ${PILE_INFO[rec.levelUps[rec.levelUps.length - 1].to].label}.`
          : rec.counted
            ? 'That counted as its review.'
            : 'Extra practice. This verse was already done for now.'
        : '';
  return (
    <>
      <div class="verse-area center stack" data-testid="game-finish" data-counted={rec?.counted ? 'yes' : 'no'}>
        {n > 0 && <Confetti count={n * 12} />}
        <h2 class="headline">{outcome.won ? WORDS[game].won : WORDS[game].lost}</h2>
        {n > 0 && <Stars n={n} />}
        {boost > 1 && settings.avatarOn && (
          <p class="star-bonus" data-testid="game-star-bonus">
            Three stars · ×{boost} coins
          </p>
        )}
        <div class="final-score" data-testid="game-final-score">
          <span class="muted small">Score</span>
          <b>{outcome.score}</b>
          {best.newScore && (
            <span class="new-best" data-testid="game-new-best">
              New best!
            </span>
          )}
        </div>
        <p class="muted measure-sm" style={{ margin: '0 auto' }} data-testid="game-verdict">
          {body}
        </p>
        {rec && rec.seeds > 0 && settings.avatarOn && <CoinCount base={rec.base} total={rec.seeds} multiplier={rec.multiplier} testid="game-seeds" why={boost > 1 ? (streaky ? 'your streak and three-star bonus' : 'your three-star bonus') : undefined} />}
        <p class="verse-text measure-sm" style={{ margin: '0 auto' }}>
          {verse.text}
        </p>
      </div>
      <Dock>
        <div class="stack">
          {run && (
            <button class="btn primary block" onClick={run.onNext} data-testid="run-next">
              {run.nextLabel}
            </button>
          )}
          {!run && nextId && outcome.won && (
            <button class="btn primary block" onClick={() => navigate(`/play/${game}/${nextId}`, true)} data-testid="game-next">
              Next verse
            </button>
          )}
          <div class="row">
            {!run && (
              <button class="btn grow" onClick={onSwap} data-testid="game-swap">
                Try {otherName}
              </button>
            )}
            <button class={`btn grow ${run || (nextId && outcome.won) ? '' : 'primary'}`} onClick={onAgain} data-testid="game-again">
              Play again
            </button>
          </div>
        </div>
      </Dock>
    </>
  );
}

/** setTimeout that is cleared when the game closes. */
function useLater() {
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return (ms: number, fn: () => void) => void timers.current.push(setTimeout(fn, ms));
}

/** A pose that plays once and then settles (the key restarts it when the same pose comes twice in a row). */
function usePose(rest: () => KnightPose) {
  const [pose, setPose] = useState<{ name: KnightPose; n: number }>({ name: 'idle', n: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const play = (name: KnightPose, ms = 400) => {
    clearTimeout(timer.current);
    setPose((p) => ({ name, n: p.n + 1 }));
    timer.current = setTimeout(() => setPose((p) => ({ name: rest(), n: p.n + 1 })), ms);
  };
  return [pose, play] as const;
}

// ---------------------------------------------------------------- Dragon Duel: strike with the next word before the fire comes

function Duel({ verse, seed, look, backdrop, onDone }: GameProps) {
  const rounds = useMemo(() => duelRounds(verse.text, seed + verse.text.length), [verse.text, seed]);
  const [at, setAt] = useState(0);
  const [hearts, setHearts] = useState(DUEL_HEARTS);
  const [slips, setSlips] = useState(0);
  const [combo, setCombo] = useState(0); // right words in a row: the blows get bigger
  const [beat, setBeat] = useState<{ kind: 'hit' | 'hurt'; n: number } | null>(null); // restarts the animations
  const [wrong, setWrong] = useState<string | null>(null);
  const [charge, setCharge] = useState(0); // the dragon drawing breath, 0 to 1
  const [score, setScore] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const dragonEl = useRef<HTMLDivElement>(null);
  const knightEl = useRef<HTMLDivElement>(null);
  const comboEl = useRef<HTMLElement>(null);
  const fxr = useRef<FxHandle>(null);
  const stop = useHitStop(stage);
  const won = at >= rounds.length;
  const lost = hearts <= 0;
  const live = useRef({ won, lost });
  live.current = { won, lost };
  const [pose, play] = usePose(() => (live.current.won ? 'cheer' : live.current.lost ? 'fall' : 'idle'));
  const later = useLater();
  const [face, setFace] = useState<DragonState | null>(null); // a moment's picture: breathing fire, or struck
  const flash = (f: DragonState, ms: number) => {
    setFace(f);
    later(ms, () => setFace((x) => (x === f ? null : x)));
  };
  useEffect(() => {
    if (!won && !lost) return;
    const t = setTimeout(() => onDone({ won, slips, score }), 1300);
    return () => clearTimeout(t);
  }, [won, lost]);
  const dragonAt = (): [number, number] => {
    const d = dragonEl.current?.getBoundingClientRect();
    const b = stage.current?.getBoundingClientRect();
    return d && b ? [d.left + d.width * 0.4 - b.left, d.top + d.height * 0.45 - b.top] : [0, 0];
  };

  const burn = () => {
    feedback.game('slip');
    later(330, () => shake(stage.current, 0.55));
    setCombo(0);
    setSlips((n) => n + 1);
    setHearts((h) => h - 1);
    setBeat((b) => ({ kind: 'hurt', n: (b?.n ?? 0) + 1 }));
    flash('breath', 700);
    setCharge(0);
    play('hurt', 900);
  };
  useTicker((dt) => {
    if (stop.eat(dt)) return;
    const next = charge + dt / duelChargeMs(at / rounds.length);
    if (next >= 1) burn(); // too slow: the dragon breathes
    else setCharge(next);
  }, !won && !lost);

  const cur = rounds[Math.min(at, rounds.length - 1)];
  const choose = (c: string, from?: Element) => {
    if (won || lost) return;
    feedback.unlock();
    if (duelRight(cur, c)) {
      flyWord(cur.word.raw, from, gapIn('duel-text'));
      const n = combo + 1;
      const p = points(n, 1 - charge);
      const [x, y] = dragonAt();
      slashWave(stage.current, pointIn(knightEl.current, stage.current, 0.75, 0.4), [x, y], isComboTier(n) || at + 1 >= rounds.length);
      fxr.current?.burst(x, y, isComboTier(n) || at + 1 >= rounds.length ? 28 : 12, SPARKS);
      fxr.current?.text(x, y - 40, `+${p}`);
      if (isComboTier(n)) {
        fxr.current?.text(x - 10, y - 80, `×${n}!`, true);
        feedback.game('tier');
      }
      feedback.game('hit', n - 1);
      stop.freeze(at + 1 >= rounds.length ? 180 : isComboTier(n) ? 110 : 60);
      shake(stage.current, at + 1 >= rounds.length ? 0.8 : isComboTier(n) ? 0.45 : 0.25);
      punch(comboEl.current);
      setScore(score + p);
      setWrong(null);
      setCombo(n);
      setBeat((b) => ({ kind: 'hit', n: (b?.n ?? 0) + 1 }));
      flash('hurt', 480);
      setAt(at + 1);
      setCharge(0);
      play('attack', 420);
    } else {
      setWrong(c);
      burn();
    }
  };
  const left = rounds.length - at;
  const fx = beat ? `${beat.kind}${beat.n}` : 'none';
  const big = combo >= 3 && beat?.kind === 'hit';
  useEffect(() => keepInView('duel-text'), [at]);
  return (
    <>
      <div class="verse-area stack play-area">
        <div class={`game-stage duel-stage ${beat?.kind ?? ''} ${won ? 'won' : ''} ${lost ? 'lost' : ''}`} style={backdrop} ref={stage} data-testid="duel-stage">
          <div class="game-hud">
            <Hearts n={hearts} of={DUEL_HEARTS} testid="duel-hearts" />
            <b class="game-score duel-score" data-testid="game-score">
              {score}
            </b>
            <div class="duel-bars">
              <div class="bar duel-hp" role="img" aria-label={`The dragon has ${left} of ${rounds.length} strength left`}>
                <i style={{ width: `${(left / rounds.length) * 100}%` }} />
              </div>
              <div class={`bar duel-charge ${charge > 0.7 ? 'hot' : ''}`} role="img" aria-label="The dragon is drawing breath" data-testid="duel-charge">
                <i style={{ width: `${charge * 100}%` }} />
              </div>
            </div>
          </div>
          <div class="game-ground" />
          <div class={`duel-knight ${beat?.kind ?? ''}`} key={`k${fx}`} ref={knightEl}>
            <AvatarFigure look={look} size={150} bare pose={pose.name} key={`${pose.name}${pose.n}`} />
          </div>
          <div class={`duel-dragon ${beat?.kind ?? ''} ${charge > 0.7 ? 'rearing' : ''}`} key={`d${fx}`} ref={dragonEl}>
            <Dragon scale={0.78} state={won ? 'sleep' : (face ?? (charge > 0.7 ? 'charge' : 'idle'))} />
          </div>
          {beat?.kind === 'hit' && (
            <div class={`duel-fx ${big ? 'big' : ''}`} key={`f${fx}`} aria-hidden="true">
              <svg class="duel-slash" viewBox="0 0 60 60" width="96" height="96">
                <path d="M6 50 Q30 4 56 10 Q34 16 16 54 Z" />
              </svg>
              <span class="duel-spark">
                <Sprite name="spark" scale={0.42} fps={10} once />
              </span>
              <b class="duel-dmg">{combo >= 3 ? `×${combo}!` : 'Hit!'}</b>
            </div>
          )}
          {beat?.kind === 'hurt' && (
            <div class="duel-flame" key={`f${fx}`} aria-hidden="true">
              <Sprite name="fire" scale={0.6} fps={10} />
            </div>
          )}
          {combo >= 2 && (
            <b class="game-combo hud-combo" ref={comboEl} data-testid="game-combo">
              ×{combo}
            </b>
          )}
          <Fx ref={fxr} />
        </div>
        <p class="verse-text duel-text" data-testid="duel-text">
          {rounds.map((r, i) => (
            <span key={i}>
              <span class={`w ${i < at ? 'ok' : i === at ? 'cur gap' : 'gap'} ${i === at - 1 ? 'fresh' : ''}`}>{i < at ? r.word.raw : ' '.repeat(Math.max(3, Math.min(8, r.word.raw.length)))}</span>{gapAfter(r.word)}
            </span>
          ))}
        </p>
      </div>
      <Dock>
        <div class="game-choices" data-testid="duel-choices">
          {cur.choices.map((c) => (
            <button key={`${at}-${c}`} class={`btn ${wrong === c ? 'shake' : ''}`} onPointerDown={(e) => (e.preventDefault(), choose(c, e.currentTarget as Element))} onClick={(e) => e.detail === 0 && choose(c, e.currentTarget as Element)} data-right={duelRight(cur, c) ? 'yes' : undefined} disabled={won || lost}>
              {c}
            </button>
          ))}
        </div>
      </Dock>
    </>
  );
}

// ---------------------------------------------------------------- Bridge Run: lay each phrase before the knight reaches the edge

/**
 * The bank is always two rows, three planks over two (v1.85.1, owner-requested: it flipped between one row and two as the words
 * changed, and the whole game moved with it), so a long word is set smaller to fit its plank instead of pushing the others about:
 * first by its length, then (`fitPlanks`) by measuring, so it fits whatever the font and the width of the screen.
 */
const plankSize = (word: string) => (word.length >= 12 ? 'xlong' : word.length >= 9 ? 'long' : '');

/** Shrink the word on any plank it does not fit, just enough (measured, so it holds for any font, and again once the fonts load). */
function useFitPlanks(box: { current: HTMLElement | null }, key: unknown) {
  useLayoutEffect(() => {
    const fit = () => {
      for (const b of box.current?.querySelectorAll<HTMLElement>('.plank') ?? []) {
        b.style.fontSize = '';
        const pad = parseFloat(getComputedStyle(b).paddingLeft) * 2 || 0;
        let size = parseFloat(getComputedStyle(b).fontSize);
        // text does not shrink exactly in proportion, so measure again until it fits (a few rounds at most)
        for (let i = 0; i < 4 && b.scrollWidth > b.clientWidth && size > 9; i++) {
          const scale = Math.min(0.97, (b.clientWidth - pad) / Math.max(1, b.scrollWidth - pad));
          size = Math.max(9, Math.floor(size * scale * 10) / 10);
          b.style.fontSize = `${size}px`;
        }
      }
    };
    fit();
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    addEventListener('resize', fit);
    return () => {
      live = false;
      removeEventListener('resize', fit);
    };
  }, [key]);
}

function Bridge({ verse, seed, look, backdrop, onDone }: GameProps) {
  const all = useMemo(() => planks(verse.text, 1), [verse.text]); // one word a plank (v1.78.0, owner-requested)
  const [laid, setLaid] = useState(0);
  const [hearts, setHearts] = useState(BRIDGE_HEARTS);
  const [slips, setSlips] = useState(0);
  const [wrong, setWrong] = useState<number | null>(null);
  const [pos, setPos] = useState(-0.9); // where the knight is, in planks: below 0 is the near cliff, `laid` is the edge
  const [rest, setRest] = useState(0); // a breather after a fall (ms left)
  const [wait, setWait] = useState(BRIDGE_START_MS); // he stands still a moment before setting off (ms left); words can be laid already
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const plankRow = useRef<HTMLDivElement>(null);
  const bankBox = useRef<HTMLDivElement>(null);
  useFitPlanks(bankBox, laid);
  const fxr = useRef<FxHandle>(null);
  const stop = useHitStop(stage);
  const across = laid >= all.length;
  const lost = hearts <= 0;
  const live = useRef({ across, lost, waiting: true });
  live.current = { across, lost, waiting: wait > 0 };
  const [pose, play] = usePose(() => (live.current.across ? 'cheer' : live.current.lost ? 'fall' : live.current.waiting ? 'idle' : 'walk'));
  useEffect(() => {
    if (!across && !lost) return;
    const t = setTimeout(() => onDone({ won: across, slips, score }), across ? 1500 : 1200);
    return () => clearTimeout(t);
  }, [across, lost]);

  const hurt = () => {
    setSlips((n) => n + 1);
    setHearts((h) => h - 1);
    setCombo(0);
    feedback.game('slip');
    shake(stage.current, 0.5);
  };
  useTicker((dt) => {
    if (stop.eat(dt)) return;
    if (lost) return;
    if (across) return setPos((p) => Math.min(all.length + 0.9, p + dt / 500)); // strides off the end onto the far cliff
    if (wait > 0) {
      if (wait - dt <= 0) play('walk', 10); // off he goes
      return setWait(wait - dt);
    }
    if (rest > 0) return setRest(rest - dt);
    const next = pos + dt / BRIDGE_PLANK_MS;
    if (next >= laid - 0.12) {
      // out of bridge: he tips over the edge, loses a heart, and climbs back a plank
      hurt();
      play('fall', 800);
      setRest(BRIDGE_FALL_REST_MS);
      setPos(Math.max(-0.9, laid - BRIDGE_FALL_BACK)); // back on the planks already laid (or the cliff), with time to answer
    } else setPos(next);
  }, pos < all.length + 0.9);

  const pick = (p: Plank, from?: Element) => {
    if (across || lost) return;
    feedback.unlock();
    if (plankFits(all, laid, p)) {
      flyWord(p.text, from, document.querySelector('[data-testid="bridge-text"] .next-slot'));
      const n = combo + 1;
      const pts = points(n, Math.max(0, Math.min(1, laid - pos - 0.2)));
      const slot = plankRow.current?.children[laid] as HTMLElement | undefined;
      const st = stage.current;
      if (slot && st) {
        const a = slot.getBoundingClientRect();
        const b = st.getBoundingClientRect();
        const x = a.left + a.width / 2 - b.left;
        const y = a.top - b.top;
        setTimeout(() => fxr.current?.burst(x, y + 6, isComboTier(n) ? 22 : 10, DUST, 0.7), 180); // when it lands
        fxr.current?.text(x, y - 18, `+${pts}`);
        if (isComboTier(n)) fxr.current?.text(x, y - 56, `×${n}!`, true);
      }
      setTimeout(() => feedback.game('thud'), 180);
      feedback.game(isComboTier(n) ? 'tier' : 'hit', n - 1);
      if (laid + 1 >= all.length) stop.freeze(160);
      setTimeout(() => shake(stage.current, laid + 1 >= all.length ? 0.5 : 0.15), 180);
      setCombo(n);
      setScore(score + pts);
      setWrong(null);
      setLaid(laid + 1);
    } else {
      setWrong(p.order);
      hurt();
      play('hurt', 400);
    }
  };
  // the bridge runs from where the near cliff's top ends (13% of the stage) to where the far one's begins (87%)
  const span = 74;
  const x = 13 + (Math.max(-0.9, Math.min(all.length + 0.9, pos)) / all.length) * span;
  const danger = !across && !lost && rest <= 0 && laid - pos < 0.45;
  useEffect(() => keepInView('bridge-text', '.next-slot'), [laid]);
  return (
    <>
      <div class="verse-area stack play-area">
        <div class={`game-stage bridge-stage ${across ? 'across' : ''} ${lost ? 'lost' : ''}`} style={{ ...backdrop, '--plank': `url(${stripUrl('plank')})` }} ref={stage} data-testid="bridge-stage" data-laid={laid} data-total={all.length}>
          <div class="game-hud">
            <Hearts n={hearts} of={BRIDGE_HEARTS} testid="bridge-hearts" />
            <b class="game-score" data-testid="game-score">
              {score}
            </b>
          </div>
          <div class="bridge-river" style={{ backgroundImage: `url(${stripUrl('river')})` }} />
          <div class="bridge-cliff near" style={{ backgroundImage: `url(${stripUrl('cliff-near')})` }} />
          <div class="bridge-cliff far" role="img" aria-label="The far tower" style={{ backgroundImage: `url(${stripUrl('cliff')})` }} />
          <div class="bridge-planks" aria-hidden="true" ref={plankRow}>
            {all.map((_, i) => (
              <i key={i} class={i < laid ? 'laid' : i === laid && danger ? 'wanted' : ''} />
            ))}
          </div>
          {slips > 0 && wrong !== null && <i class="bridge-drop" key={`drop${slips}`} style={{ left: `${13 + (laid / all.length) * span}%` }} aria-hidden="true" />}
          <div class={`bridge-walker ${rest > 0 ? 'fell' : ''} ${danger ? 'danger' : ''}`} style={{ left: `${x}%` }} key={`w${rest > 0 ? slips : 'on'}`}>
            <AvatarFigure look={look} size={100} bare pose={rest > 0 ? 'fall' : pose.name} key={`${rest > 0 ? 'fall' : pose.name}${pose.n}`} />
          </div>
          <Fx ref={fxr} />
        </div>
        <p class="verse-text bridge-text" data-testid="bridge-text">
          {laid === 0 ? <span class="muted">Tap the word that comes first.</span> : joinWords(all.slice(0, laid - 1).map((p) => ({ raw: p.text, tight: p.tight })))}
          {laid > 0 && (
            <>
              {laid > 1 ? gapAfter(all[laid - 2]) : ''}
              <span class="bridge-fresh" key={laid}>
                {all[laid - 1].text}
              </span>
            </>
          )}{' '}
          <span class="next-slot" aria-hidden="true" />
        </p>
      </div>
      <Dock>
        <div class="bridge-bank" data-testid="bridge-bank" ref={bankBox}>
          {bank(all, laid, seed + verse.text.length).map((p) => {
            const word = p.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') || p.text;
            return (
              <button key={p.order} class={`btn plank ${plankSize(word)} ${wrong === p.order ? 'shake' : ''}`} onPointerDown={(e) => (e.preventDefault(), pick(p, e.currentTarget as Element))} onClick={(e) => e.detail === 0 && pick(p, e.currentTarget as Element)} data-order={p.order} disabled={across || lost}>
                {word}
              </button>
            );
          })}
        </div>
      </Dock>
    </>
  );
}

// ---------------------------------------------------------------- the games' home

const ART: Record<GameId, () => preact.JSX.Element> = {
  gate: () => <Pic name="gate" size={40} />,
  burrows: () => <Sprite name="burrow-pop" scale={0.24} frame={3} />,
  duel: () => <Sprite name="dragon-idle" scale={0.22} frame={0} />,
  bridge: () => <Pic name="cliff" size={38} />,
};

/** Up to three small stars: the best this device has won with on this game and verse. */
function BestStars({ n }: { n: number }) {
  return (
    <span class="best-stars" aria-label={n ? `Best: ${n} of 3 stars` : 'Not won yet'}>
      {[1, 2, 3].map((i) => (
        <i key={i} class={i <= n ? 'on' : ''} />
      ))}
    </span>
  );
}

export function PlayHub() {
  const { data, settings } = useApp();
  const best = settings.gameBest ?? {};
  const { look, style } = useBackdrop();
  const now = Date.now();
  const verses = liveVerses(data);
  const queue = buildTodayQueue(data, now);
  const ready = (v: Verse) => verseStatus(data, v, now).state === 'ready';
  const sorted = [...verses].sort((a, b) => (queue.includes(a.id) ? queue.indexOf(a.id) : 1e6) - (queue.includes(b.id) ? queue.indexOf(b.id) : 1e6));
  const [chosen, setChosen] = useState<string | null>(null);
  const verse = sorted.find((v) => v.id === chosen) ?? sorted[0];
  if (!verse) {
    return (
      <div class="scroll">
        <div class="narrow stack">
          <h1 class="headline">Battle</h1>
          <EmptyState mark="book" title="Add a verse to play with" testid="play-empty">
            <button class="btn primary block" onClick={() => navigate('/add')}>
              Add a verse
            </button>
          </EmptyState>
        </div>
      </div>
    );
  }
  const readyCount = sorted.filter(ready).length;
  return (
    <div class="scroll">
      <div class="narrow stack" data-testid="play-hub">
        <div class="row spread">
          <h1 class="headline">Battle</h1>
          <div class="row gap-2">
            <span class="hub-stars" data-testid="hub-stars" title="Stars you have won, across every game and verse">
              <i class="best-star" aria-hidden="true" />
              {totalStars(best)}
            </span>
            <button class={`icon-btn sound-toggle ${settings.soundOn ? 'on' : ''}`} onClick={() => (updateSettings({ soundOn: !settings.soundOn }), setTimeout(() => feedback.game('tier'), 30))} aria-pressed={settings.soundOn} aria-label={settings.soundOn ? 'Sound is on. Turn it off' : 'Sound is off. Turn it on'} data-testid="game-sound">
              <Icon name={settings.soundOn ? 'sound' : 'mute'} />
            </button>
          </div>
        </div>
        <div class="game-stage hub-stage" style={style} aria-hidden="true">
          <div class="game-ground" />
          <div class="hub-knight">
            <AvatarFigure look={look} size={128} bare pose="march" />
          </div>
          <div class="hub-goblin">
            <Sprite name="goblin-walk" scale={0.36} fps={7} />
          </div>
          <div class="hub-dragon">
            <Dragon scale={0.56} />
          </div>
        </div>
        <button class="btn primary block" onClick={() => navigate('/play/campaign')} data-testid="play-campaign">
          Start a campaign
        </button>
        {readyCount > 0 && (
          <button class="btn block" onClick={() => navigate('/play/run')} data-testid="play-run">
            Battle today’s reviews · {readyCount}
          </button>
        )}
        <label class="stack gap-1">
          <span class="label">
            Verse {readyCount > 0 && <span class="muted">· {readyCount} ready today</span>} <span class="muted">· {verseStars(best, verse.id)} of {GAMES.length * 3} stars</span>
          </span>
          <select class="input" value={verse.id} onChange={(e) => setChosen((e.target as HTMLSelectElement).value)} data-testid="play-verse">
            {sorted.map((v) => (
              <option key={v.id} value={v.id}>
                {formatRef(v)}
                {ready(v) ? ' · ready' : ''}
              </option>
            ))}
          </select>
        </label>
        <ul class="game-cards">
          {GAMES.map((g) => (
            <li key={g.id}>
              <button class="game-card" onClick={() => navigate(`/play/${g.id}/${verse.id}`)} data-testid={`hub-${g.id}`}>
                <span class="game-card-art">{ART[g.id]()}</span>
                <span class="game-card-text">
                  <strong>
                    {g.name} <BestStars n={best[bestKey(g.id, verse.id)]?.stars ?? 0} />
                  </strong>
                  <small class="muted">{g.blurb}</small>
                  {best[bestKey(g.id, verse.id)] && <small class="muted">Best {best[bestKey(g.id, verse.id)].score}</small>}
                </span>
                <Icon name="arrow" />
              </button>
            </li>
          ))}
        </ul>
        <p class="muted small" style={{ margin: 0 }}>
          Win a game and it counts as that verse’s review. Weekly, Monthly and Yearly verses need three stars (no slips).
        </p>
      </div>
    </div>
  );
}
