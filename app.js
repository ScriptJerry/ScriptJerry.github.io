(function (global) {
  "use strict";

  const DATA = global.BR2026_DATA;
  if (!DATA) {
    throw new Error("BR2026_DATA não encontrado. Verifique o carregamento de data.js.");
  }

  const ESPN_PRIMARY_URL = "https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard?dates=20261202";
  const ESPN_FALLBACK_URL = "https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard";
  const POLL_INTERVAL_MS = 15000;

  const teamBaseMap = new Map(DATA.PRE_ROUND_38_STANDINGS.map((t) => [t.id, t]));
  const fixtureMap = new Map(DATA.ROUND_38_FIXTURES.map((f) => [f.key, f]));

  const state = {
    mode: "live", // "live"
    tableFilter: "z4", // "z4" | "all"
    showExtraCols: false,
    showOtherMatches: false,
    soundEnabled: false,
    isFetching: false,
    lastSuccessAt: null,
    lastError: null,
    nextPollAt: Date.now() + POLL_INTERVAL_MS,
    liveMatches: createInitialMatches(),
    simMatches: createInitialMatches("sim"),
    previousGoalKeys: new Set(),
    hasBootstrappedLive: false,
    toasts: []
  };

  let pollTimerId = null;
  let tickTimerId = null;
  let audioCtx = null;

  function createInitialMatches(mode) {
    const map = {};
    for (const fix of DATA.ROUND_38_FIXTURES) {
      map[fix.key] = {
        key: fix.key,
        espnEventId: null,
        homeId: fix.homeId,
        awayId: fix.awayId,
        homeScore: 0,
        awayScore: 0,
        state: mode === "sim" ? "in" : "pre",
        statusName: mode === "sim" ? "SIMULATED" : "STATUS_SCHEDULED",
        displayClock: mode === "sim" ? "SIM" : "21:30",
        venue: fix.venue,
        isKey: fix.isKey,
        isCorinthians: fix.isCorinthians,
        isDirectDuel: fix.isDirectDuel,
        priority: fix.priority,
        importanceLabel: fix.importanceLabel,
        events: []
      };
    }
    return map;
  }

  function cloneMatches(srcMap) {
    const out = {};
    for (const [k, v] of Object.entries(srcMap)) {
      out[k] = { ...v, events: (v.events || []).map((e) => ({ ...e })) };
    }
    return out;
  }

  function getActiveMatches() {
    if (state.mode === "simulator") {
      const cloned = cloneMatches(state.simMatches);
      const targetState = state.simTreatAsFinal ? "post" : "in";
      for (const m of Object.values(cloned)) {
        m.state = targetState;
        m.displayClock = state.simTreatAsFinal ? "FIM (SIM)" : "AO VIVO (SIM)";
      }
      return cloned;
    }
    return state.liveMatches;
  }

  // ==========================
  // ESPN LIVE FETCHING
  // ==========================
  async function fetchScoreboard() {
    if (state.isFetching) return;
    state.isFetching = true;
    renderSyncStatus();

    try {
      let json = await fetchJsonNoPreflight(ESPN_PRIMARY_URL);
      if (!json || !Array.isArray(json.events) || json.events.length === 0) {
        json = await fetchJsonNoPreflight(ESPN_FALLBACK_URL);
      }

      if (!json || !Array.isArray(json.events)) {
        throw new Error("Resposta inválida da API ESPN.");
      }

      const parsed = parseEspnEvents(json.events);
      detectGoalAlerts(parsed);
      state.liveMatches = parsed;
      state.lastSuccessAt = new Date();
      state.lastError = null;
      state.hasBootstrappedLive = true;
    } catch (err) {
      state.lastError = err && err.message ? err.message : "Falha na conexão";
    } finally {
      state.isFetching = false;
      state.nextPollAt = Date.now() + POLL_INTERVAL_MS;
      renderAll();
    }
  }

  async function fetchJsonNoPreflight(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  }

  function parseEspnEvents(events) {
    const nextMap = createInitialMatches("live");

    for (const ev of events) {
      const comp = ev.competitions && ev.competitions[0];
      if (!comp || !Array.isArray(comp.competitors)) continue;

      const homeComp = comp.competitors.find((c) => c.homeAway === "home") || comp.competitors[0];
      const awayComp = comp.competitors.find((c) => c.homeAway === "away") || comp.competitors[1];
      if (!homeComp || !awayComp) continue;

      const homeId = String(homeComp.id || (homeComp.team && homeComp.team.id) || "");
      const awayId = String(awayComp.id || (awayComp.team && awayComp.team.id) || "");
      const key = `${homeId}-${awayId}`;
      const baseFix = fixtureMap.get(key);
      if (!baseFix) continue;

      const statusObj = comp.status || ev.status || {};
      const statusType = statusObj.type || {};
      const matchState = statusType.state || "pre"; // "pre" | "in" | "post"
      const statusName = statusType.name || "STATUS_SCHEDULED";

      let displayClock = "21:30";
      if (matchState === "in") {
        if (statusName === "STATUS_HALFTIME") {
          displayClock = "INT";
        } else {
          displayClock = statusObj.displayClock || statusType.shortDetail || "AO VIVO";
        }
      } else if (matchState === "post") {
        displayClock = "FIM";
      }

      const parsedDetails = parseMatchDetails(comp.details || [], homeId, awayId);

      nextMap[key] = {
        ...nextMap[key],
        espnEventId: ev.id || null,
        homeScore: parseInt(homeComp.score, 10) || 0,
        awayScore: parseInt(awayComp.score, 10) || 0,
        state: matchState,
        statusName,
        displayClock,
        venue: (comp.venue && comp.venue.fullName) || baseFix.venue,
        events: parsedDetails
      };
    }

    return nextMap;
  }

  function parseMatchDetails(details, homeId, awayId) {
    if (!Array.isArray(details)) return [];
    const items = [];

    for (let i = 0; i < details.length; i++) {
      const d = details[i];
      const isGoal = Boolean(d.scoringPlay);
      const isRed = Boolean(d.redCard);
      if (!isGoal && !isRed) continue;

      const teamId = d.team && d.team.id ? String(d.team.id) : "";
      const side = teamId === homeId ? "home" : teamId === awayId ? "away" : "neutral";
      const clockVal = d.clock && typeof d.clock.value === "number" ? d.clock.value : i * 60;
      const minute = (d.clock && d.clock.displayValue) || "";
      const athlete = d.athletesInvolved && d.athletesInvolved[0];
      const playerName = athlete ? (athlete.shortName || athlete.displayName || "Jogador") : "Jogador";

      let tag = "";
      if (d.ownGoal) tag = " (GC)";
      else if (d.penaltyKick) tag = " (P)";

      items.push({
        id: `${teamId}-${clockVal}-${isGoal ? "G" : "R"}-${playerName}-${i}`,
        type: isGoal ? "goal" : "red",
        teamId,
        side,
        clockValue: clockVal,
        minute,
        playerName: `${playerName}${tag}`
      });
    }

    return items.sort((a, b) => a.clockValue - b.clockValue);
  }

  function detectGoalAlerts(parsedMap) {
    const newKeys = new Set();
    const newlyScored = [];

    for (const m of Object.values(parsedMap)) {
      if (!m.isKey) continue;
      for (const ev of m.events) {
        if (ev.type !== "goal") continue;
        const gk = `${m.key}:${ev.id}`;
        newKeys.add(gk);
        if (state.hasBootstrappedLive && !state.previousGoalKeys.has(gk)) {
          newlyScored.push({ match: m, ev });
        }
      }
      // Fallback caso a API atualize o placar antes dos detalhes
      const scoreSig = `${m.key}:SCORE:${m.homeScore}-${m.awayScore}`;
      newKeys.add(scoreSig);
      if (
        state.hasBootstrappedLive &&
        m.state === "in" &&
        (m.homeScore > 0 || m.awayScore > 0) &&
        !state.previousGoalKeys.has(scoreSig) &&
        newlyScored.every((n) => n.match.key !== m.key)
      ) {
        newlyScored.push({
          match: m,
          ev: { type: "goal", minute: m.displayClock, playerName: "Gol confirmado", teamId: null }
        });
      }
    }

    state.previousGoalKeys = newKeys;

    if (newlyScored.length > 0 && state.mode === "live") {
      for (const item of newlyScored.slice(0, 3)) {
        const hTeam = teamBaseMap.get(item.match.homeId);
        const aTeam = teamBaseMap.get(item.match.awayId);
        const scorerTeam = item.ev.teamId ? teamBaseMap.get(item.ev.teamId) : null;
        const title = scorerTeam ? `GOOOL DO ${scorerTeam.shortName.toUpperCase()}!` : "ATUALIZAÇÃO DE PLACAR!";
        const body = `${hTeam.abbr} ${item.match.homeScore} x ${item.match.awayScore} ${aTeam.abbr} (${item.ev.minute || "Ao vivo"}) — ${item.ev.playerName}`;
        pushToast(title, body, item.match.isCorinthians ? "corinthians" : "alert");
      }
      playGoalChime();
    }
  }

  // ==========================
  // CBF STANDINGS & TIEBREAKERS
  // ==========================
  function computeStandings(matchesMap, isSimulator) {
    const table = DATA.PRE_ROUND_38_STANDINGS.map((t) => ({
      ...t,
      tiebreakNote: ""
    }));
    const rowById = new Map(table.map((t) => [t.id, t]));

    for (const m of Object.values(matchesMap)) {
      const isActive = isSimulator ? true : (m.state === "in" || m.state === "post");
      if (!isActive) continue;

      const home = rowById.get(m.homeId);
      const away = rowById.get(m.awayId);
      if (!home || !away) continue;

      const hg = Number(m.homeScore) || 0;
      const ag = Number(m.awayScore) || 0;

      home.j += 1;
      away.j += 1;
      home.gp += hg;
      home.gc += ag;
      away.gp += ag;
      away.gc += hg;
      home.sg = home.gp - home.gc;
      away.sg = away.gp - away.gc;

      if (hg > ag) {
        home.p += 3;
        home.v += 1;
        away.d += 1;
      } else if (hg < ag) {
        away.p += 3;
        away.v += 1;
        home.d += 1;
      } else {
        home.p += 1;
        away.p += 1;
        home.e += 1;
        away.e += 1;
      }
    }

    // 1. Ordena pelos 4 critérios numéricos oficiais da CBF: P -> V -> SG -> GP
    table.sort((a, b) => {
      if (b.p !== a.p) return b.p - a.p;
      if (b.v !== a.v) return b.v - a.v;
      if (b.sg !== a.sg) return b.sg - a.sg;
      if (b.gp !== a.gp) return b.gp - a.gp;
      return a.baseRank - b.baseRank;
    });

    // 2. Aplica o 5º critério oficial da CBF (Confronto Direto) SOMENTE quando exatamente 2 clubes empatam em P, V, SG e GP
    const h2hPool = buildH2HPool(matchesMap, isSimulator);
    let idx = 0;
    while (idx < table.length) {
      let end = idx + 1;
      while (
        end < table.length &&
        table[end].p === table[idx].p &&
        table[end].v === table[idx].v &&
        table[end].sg === table[idx].sg &&
        table[end].gp === table[idx].gp
      ) {
        end++;
      }

      if (end - idx === 2) {
        const t1 = table[idx];
        const t2 = table[idx + 1];
        const cmp = compareHeadToHead(t1.id, t2.id, h2hPool);
        if (cmp !== 0) {
          if (cmp > 0) {
            table[idx] = t2;
            table[idx + 1] = t1;
          }
          table[idx].tiebreakNote = "Confronto Direto (+)";
          table[idx + 1].tiebreakNote = "Confronto Direto (-)";
        }
      }
      idx = end;
    }

    // 3. Anota o critério que desempatou clubes com a mesma pontuação (foco nos envolvidos no Z-4)
    for (let i = 0; i < table.length; i++) {
      const curr = table[i];
      curr.rank = i + 1;
      curr.rankDelta = curr.baseRank - curr.rank;

      if (!curr.tiebreakNote) {
        const prev = i > 0 ? table[i - 1] : null;
        const next = i < table.length - 1 ? table[i + 1] : null;
        const tiedNeighbor = (prev && prev.p === curr.p) ? prev : (next && next.p === curr.p ? next : null);
        if (tiedNeighbor) {
          curr.tiebreakNote = describeTiebreakReason(curr, tiedNeighbor);
        }
      }
    }

    return table;
  }

  function buildH2HPool(matchesMap, isSimulator) {
    const pool = DATA.H2H_MATCHES_2026.map((m) => ({ ...m }));
    const greMir = matchesMap["6273-9169"];
    if (greMir && (isSimulator || greMir.state === "in" || greMir.state === "post")) {
      pool.push({
        home: "6273",
        away: "9169",
        hg: Number(greMir.homeScore) || 0,
        ag: Number(greMir.awayScore) || 0
      });
    }
    return pool;
  }

  function getHeadToHeadStats(idA, idB, h2hPool) {
    let ptsA = 0;
    let ptsB = 0;
    let sgA = 0;
    let sgB = 0;
    let games = 0;

    for (const m of h2hPool) {
      if ((m.home === idA && m.away === idB) || (m.home === idB && m.away === idA)) {
        games++;
        const goalsA = m.home === idA ? m.hg : m.ag;
        const goalsB = m.home === idB ? m.hg : m.ag;
        sgA += goalsA - goalsB;
        sgB += goalsB - goalsA;
        if (goalsA > goalsB) ptsA += 3;
        else if (goalsB > goalsA) ptsB += 3;
        else {
          ptsA += 1;
          ptsB += 1;
        }
      }
    }

    return { games, ptsA, ptsB, sgA, sgB };
  }

  function compareHeadToHead(idA, idB, h2hPool) {
    const h2h = getHeadToHeadStats(idA, idB, h2hPool);
    if (h2h.games === 0) return 0;
    if (h2h.ptsA !== h2h.ptsB) return h2h.ptsB - h2h.ptsA;
    if (h2h.sgA !== h2h.sgB) return h2h.sgB - h2h.sgA;
    return 0;
  }

  function describeTiebreakReason(a, b) {
    if (a.v !== b.v) return "Critério: Vitórias";
    if (a.sg !== b.sg) return "Critério: Saldo de Gols";
    if (a.gp !== b.gp) return "Critério: Gols Pró";
    return "Critério: Confronto Direto";
  }

  // ==========================
  // CORINTHIANS RELEGATION ANALYZER
  // ==========================
  function analyzeCorinthiansStatus(standings, matchesMap, isSimulator) {
    const rowById = new Map(standings.map((t) => [t.id, t]));
    const corRow = rowById.get(DATA.CORINTHIANS_ID);
    const vitRow = rowById.get("3457");
    const mirRow = rowById.get("9169");
    const botRow = rowById.get("6086");
    const intRow = rowById.get("1936");
    const greRow = rowById.get("6273");

    const corMatch = matchesMap["4936-874"];
    const intMatch = matchesMap["2022-1936"];
    const greMirMatch = matchesMap["6273-9169"];
    const botMatch = matchesMap["2674-6086"];
    const vitMatch = matchesMap["3454-3457"];

    const rivalEntries = [
      { row: vitRow, match: vitMatch },
      { row: mirRow, match: greMirMatch },
      { row: botRow, match: botMatch },
      { row: intRow, match: intMatch },
      { row: greRow, match: greMirMatch }
    ];

    const rivalsAhead = rivalEntries.filter((r) => r.row.rank < corRow.rank);
    const rivalsAheadCount = rivalsAhead.length;

    const corMatchActive = isSimulator ? true : (corMatch.state === "in" || corMatch.state === "post");
    const corWinning = corMatchActive && corMatch.awayScore > corMatch.homeScore;
    const corDrawing = corMatchActive && corMatch.awayScore === corMatch.homeScore;
    const corLosing = corMatchActive && corMatch.awayScore < corMatch.homeScore;

    const keyMatches = [corMatch, intMatch, greMirMatch, botMatch, vitMatch];
    const allKeyFinal = keyMatches.every((m) => m.state === "post");

    // Verificação matemática de permanência garantida
    const corMinPts = corMatch.state === "post" ? corRow.p : 44;
    let eliminatedRivals = 0;

    for (const r of rivalEntries) {
      if (r.match.state !== "post") continue;
      if (r.row.p < corMinPts) {
        eliminatedRivals++;
      } else if (corMatch.state === "post" && r.row.p === corRow.p && corRow.rank < r.row.rank) {
        eliminatedRivals++;
      }
    }

    const corGuaranteedSafe =
      (corMatch.state === "post" && corMatch.awayScore >= corMatch.homeScore) ||
      eliminatedRivals >= 2;

    let statusCode = "SAFE_LIVE_OR_PRE";
    let theme = "pre";
    let badgeText = "PRÉ-JOGO • 38ª RODADA";
    let moodText = "😌 Tranquilo na Fiel";
    let headline = "PRATICAMENTE SALVO — DEPENDE SÓ DE SI";
    let subtext =
      "Em 14º (44 pts, SG 0), um empate contra o Remo sela a Série A; derrota só rebaixa com 4 tropeços extremos.";

    if (corGuaranteedSafe || (allKeyFinal && corRow.rank <= 16)) {
      statusCode = "SAFE_CONFIRMED";
      theme = "safe";
      badgeText = "MATEMATICAMENTE SALVO";
      moodText = "😌 Missão Cumprida";
      headline = "SÉRIE A 2027 GARANTIDA!";
      subtext =
        corMatch.state === "post" && corMatch.awayScore >= corMatch.homeScore
          ? `Com ${corRow.p} pontos (${corRow.rank}º lugar), o Timão não pode mais ser alcançado pelo Z-4.`
          : `Permanência confirmada em ${corRow.rank}º com ${corRow.p} pontos pelos resultados dos concorrentes.`;
    } else if (allKeyFinal && corRow.rank >= 17) {
      statusCode = "RELEGATED_CONFIRMED";
      theme = "danger";
      badgeText = "FIM DA RODADA • Z-4";
      moodText = "😔 Queda Confirmada";
      headline = "REBAIXAMENTO CONFIRMADO";
      subtext = `Fim dos jogos: o Corinthians terminou em ${corRow.rank}º com ${corRow.p} pts (SG ${formatSigned(corRow.sg)}).`;
    } else if (corRow.rank >= 17) {
      statusCode = "IN_Z4_LIVE";
      theme = "danger";
      badgeText = "ALERTA MÁXIMO • Z-4 AO VIVO";
      moodText = "🚨 Sufoco Máximo!";
      headline = `NO Z-4 AGORA (${corRow.rank}º LUGAR)!`;
      subtext = `${rivalsAheadCount} rivais diretos estão à frente agora — o Timão precisa de gol ou tropeço rival.`;
    } else if (corMatchActive && corLosing) {
      statusCode = "WARNING_LOSING";
      theme = "warning";
      badgeText = "EM ALERTA AO VIVO";
      moodText = (rivalsAheadCount >= 3 || (corRow.sg - intRow.sg) <= 2) ? "💓 Coração a Mil" : "👀 Olho no Placar";
      headline = `PERDENDO, MAS FORA DO Z-4 (${corRow.rank}º)`;
      const diff = corMatch.homeScore - corMatch.awayScore;
      subtext = `Derrota por ${diff} gol(s) (SG ${formatSigned(corRow.sg)}), mas apenas ${rivalsAheadCount} de 4 rivais necessários estão à frente.`;
    } else if (corMatchActive && (corWinning || corDrawing)) {
      statusCode = "SAFE_LIVE_OR_PRE";
      theme = "safe";
      badgeText = "SEGURO AO VIVO";
      moodText = "😎 Tudo Sob Controle";
      headline = corWinning
        ? `SEGURO NA SÉRIE A (${corRow.rank}º • ${corRow.p} PTS)`
        : `EMPATE SELA A SÉRIE A (${corRow.rank}º • ${corRow.p} PTS)`;
      subtext = corWinning
        ? `Vencendo o Remo por ${corMatch.awayScore}x${corMatch.homeScore}, o Timão chega a ${corRow.p} pontos e zera qualquer risco.`
        : `Empate parcial (${corMatch.homeScore}x${corMatch.awayScore}) leva a ${corRow.p} pts — acima do máximo de Inter e Grêmio (44).`;
    }

    // Diagnóstico detalhado dos 5 fatores
    const conditions = buildConditionDiagnostics(
      { corRow, vitRow, mirRow, botRow, intRow, greRow },
      { corMatch, intMatch, greMirMatch, botMatch, vitMatch },
      { corMatchActive, corWinning, corDrawing, corLosing },
      standings
    );

    return {
      statusCode,
      theme,
      badgeText,
      moodText,
      headline,
      subtext,
      corRow,
      rivalsAheadCount,
      rivalsAhead,
      corGuaranteedSafe,
      allKeyFinal,
      conditions
    };
  }

  function buildConditionDiagnostics(rows, matches, flags, standings) {
    const { corRow, vitRow, mirRow, botRow, intRow, greRow } = rows;
    const { corMatch, intMatch, greMirMatch, botMatch, vitMatch } = matches;
    const { corMatchActive, corWinning, corDrawing, corLosing } = flags;

    // 1. Remo x Corinthians
    let c1Status = "ok";
    let c1Title = "Remo x Corinthians";
    let c1Badge = "PRÉ-JOGO";
    let c1Detail = "Vitória ou empate leva a 45+ pts e garante a Série A na hora.";
    if (corMatchActive) {
      if (corWinning) {
        c1Status = "ok";
        c1Badge = "TIMÃO VENCENDO";
        c1Detail = `Placar ${corMatch.homeScore}x${corMatch.awayScore} leva o COR a ${corRow.p} pts. Risco ZERO de queda.`;
      } else if (corDrawing) {
        c1Status = "ok";
        c1Badge = "EMPATE BASTA";
        c1Detail = `Com ${corRow.p} pts e SG ${formatSigned(corRow.sg)}, Inter e Grêmio (máx. 44 pts) não alcançam mais.`;
      } else {
        c1Status = "danger";
        c1Badge = "TIMÃO PERDENDO";
        c1Detail = `Derrota por ${corMatch.homeScore - corMatch.awayScore} gol(s) mantém COR em 44 pts e reduz SG para ${formatSigned(corRow.sg)}.`;
      }
    }

    // 2. Cruzeiro x Internacional (cálculo exato de SG / GP / Confronto Direto)
    const sgGapInt = corRow.sg - intRow.sg; // Positivo = COR na frente no SG
    const intAhead = intRow.rank < corRow.rank;
    const intActive = intMatch.state === "in" || intMatch.state === "post";
    let c2Status = "ok";
    let c2Badge = "INTER ATRÁS";
    let c2Detail = "";

    if (corRow.p >= 45) {
      c2Status = "ok";
      c2Badge = "SEM ALCANCE";
      c2Detail = `Com COR chegando a ${corRow.p} pts, o Inter (máx. 44 pts) não pode ultrapassar.`;
    } else if (intAhead) {
      c2Status = "danger";
      c2Badge = "INTER ULTRAPASSOU!";
      c2Detail = `INT (${intRow.p} pts, SG ${formatSigned(intRow.sg)}, GP ${intRow.gp}) está à frente do COR (${corRow.p} pts, SG ${formatSigned(corRow.sg)}, GP ${corRow.gp})${intRow.tiebreakNote ? ` via ${intRow.tiebreakNote}` : ""}.`;
    } else if (intMatch.state === "post" && intRow.p < 44) {
      c2Status = "ok";
      c2Badge = "ELIMINADO";
      c2Detail = `Inter fechou com ${intRow.p} pts e não ameaça mais o Corinthians.`;
    } else {
      // Ainda não ultrapassou, calcula quantos gols combinados faltam (considerando derrota mínima do COR se pré-jogo)
      const intWinning = intActive && intMatch.awayScore > intMatch.homeScore;
      const goalsToEqualSG = Math.max(0, sgGapInt);
      // Nota: INT tem vantagem no confronto direto (6x0) se empatar em P, V, SG e GP!
      c2Status = intWinning || corLosing ? "warn" : "ok";
      c2Badge = intWinning ? `INTER VENCE (${intMatch.homeScore}x${intMatch.awayScore})` : "PRECISA DE GOLEADA";
      if (intRow.p === corRow.p) {
        c2Detail = `Ambos com 44 pts e 11V. Timão tem SG ${formatSigned(corRow.sg)} vs ${formatSigned(intRow.sg)} do Inter (faltam ${goalsToEqualSG} gol(s) combinados para igualar o SG; no empate exato de SG e GP, Inter leva no Confronto Direto).`;
      } else {
        c2Detail = `Inter (41 pts, SG -7) precisa vencer o Cruzeiro e tirar diferença combinada de 7+ gols no saldo (ex.: COR perder de 3 e INT vencer por 4).`;
      }
    }

    // 3. Santos x Botafogo
    const botAhead = botRow.rank < corRow.rank;
    let c3Status = botAhead ? "danger" : "ok";
    let c3Badge = botAhead ? "BOTAFOGO À FRENTE" : "BOTAFOGO ATRÁS";
    let c3Detail = "";
    if (corRow.p >= 45 && botRow.p <= 44) {
      c3Status = "ok";
      c3Badge = "ATRÁS DO TIMÃO";
      c3Detail = `Botafogo tem ${botRow.p} pts; com COR a ${corRow.p} pts, precisa vencer (46 pts) ou já ficou atrás.`;
    } else if (botAhead) {
      c3Status = "danger";
      c3Badge = `${botRow.p} PTS (${botRow.rank}º)`;
      c3Detail = `Botafogo soma ${botRow.p} pts (SG ${formatSigned(botRow.sg)}) e está à frente do Corinthians.`;
    } else if (botMatch.state === "post") {
      c3Status = "ok";
      c3Badge = "SEM RISCO";
      c3Detail = `Botafogo encerrou com ${botRow.p} pts (SG ${formatSigned(botRow.sg)}), atrás do Timão.`;
    } else {
      c3Status = botMatch.state === "in" && botMatch.awayScore === botMatch.homeScore ? "ok" : "warn";
      c3Badge = `${botRow.p} PTS`;
      c3Detail = `Botafogo (43 pts, SG ${formatSigned(botRow.sg)}) ultrapassa COR se vencer na Vila Belmiro (46 pts), ou se empatar com derrota corintiana por 12+ gols.`;
    }

    // 4. Grêmio x Mirassol (Confronto Direto!)
    const mirAhead = mirRow.rank < corRow.rank;
    const greAhead = greRow.rank < corRow.rank;
    const greMirActive = greMirMatch.state === "in" || greMirMatch.state === "post";
    let c4Status = "ok";
    let c4Badge = "DUELO DIRETO";
    let c4Detail = "";

    if (greAhead && mirAhead) {
      c4Status = "danger";
      c4Badge = "AMBOS À FRENTE!";
      c4Detail = `Grêmio (${greRow.p} pts, SG ${formatSigned(greRow.sg)}) e Mirassol (${mirRow.p} pts) estão ambos acima do COR.`;
    } else if (greAhead) {
      c4Status = "warn";
      c4Badge = "GRÊMIO PASSOU";
      c4Detail = `Grêmio (${greRow.p} pts, SG ${formatSigned(greRow.sg)}) passou o COR, mas Mirassol (${mirRow.p} pts) ficou atrás.`;
    } else if (mirAhead) {
      c4Status = greMirMatch.state === "post" ? "ok" : "warn";
      c4Badge = "MIRASSOL À FRENTE";
      c4Detail = `Mirassol (${mirRow.p} pts) está à frente, mas com esse resultado o Grêmio (${greRow.p} pts, SG ${formatSigned(greRow.sg)}) não alcança o COR!`;
    } else if (greMirActive && greMirMatch.homeScore === greMirMatch.awayScore) {
      c4Status = "ok";
      c4Badge = "EMPATE AJUDA COR";
      c4Detail = `Empate mantém Mirassol (45) à frente se COR perder, mas elimina o Grêmio (${greRow.p} pts).`;
    } else {
      c4Status = "ok";
      c4Badge = "BENEFICIA O TIMÃO";
      c4Detail = `Como jogam entre si: se Mirassol vencer/empatar, Grêmio não chega a 44 pts. Se Grêmio vencer (44 pts), ainda precisa tirar 9 gols de saldo (COR tem 6x0 no confronto direto).`;
    }

    // 5. Vasco x Vitória (Critério de Vitórias!)
    const vitAhead = vitRow.rank < corRow.rank;
    let c5Status = vitAhead ? "warn" : "ok";
    let c5Badge = vitAhead ? `VIT À FRENTE (${vitRow.v}V)` : `TIMÃO NA FRENTE`;
    let c5Detail = "";
    if (corRow.p > vitRow.p) {
      c5Status = "ok";
      c5Badge = "SUPERADO NOS PTS";
      c5Detail = `Com ${corRow.p} pts, o Corinthians supera o Vitória (${vitRow.p} pts).`;
    } else {
      c5Status = vitAhead ? "warn" : "ok";
      c5Badge = `${vitRow.p} PTS • ${vitRow.v}V`;
      c5Detail = `Vitória já tem ${vitRow.v} vitórias contra ${corRow.v} do COR. Se o Timão não vencer o Remo, o Vitória fica à frente pelo 2º critério (V), mesmo perdendo para o Vasco.`;
    }

    return [
      {
        id: "cor",
        title: c1Title,
        status: c1Status,
        badge: c1Badge,
        summary: corMatchActive
          ? (corLosing ? `Perdendo por ${corMatch.homeScore - corMatch.awayScore} gol(s) (SG ${formatSigned(corRow.sg)})` : `Pontuando (${corRow.p} pts) — risco zero`)
          : "Empate ou vitória garante 45+ pts e Série A na hora",
        detail: c1Detail,
        meter: null
      },
      {
        id: "int",
        title: "Internacional & Saldo de Gols",
        status: c2Status,
        badge: c2Badge,
        summary: corRow.p >= 45
          ? "Sem alcance matemático com COR a 45+ pts"
          : (intAhead ? `Inter à frente (SG ${formatSigned(intRow.sg)} vs ${formatSigned(corRow.sg)})` : `Faltam ${Math.max(1, sgGapInt)} gol(s) combinados no SG`),
        detail: c2Detail,
        meter: {
          leftLabel: `SG COR: ${formatSigned(corRow.sg)}`,
          rightLabel: `SG INT: ${formatSigned(intRow.sg)}`,
          gapText: sgGapInt > 0 ? `Vantagem COR: +${sgGapInt}` : sgGapInt === 0 ? "Saldo empatado (INT leva no CD)" : `INT +${Math.abs(sgGapInt)} à frente`,
          pct: Math.max(8, Math.min(92, 50 + sgGapInt * 4))
        }
      },
      {
        id: "bot",
        title: "Santos x Botafogo",
        status: c3Status,
        badge: c3Badge,
        summary: botAhead ? `Botafogo à frente com ${botRow.p} pts` : "Botafogo (43 pts) precisa vencer na Vila Belmiro",
        detail: c3Detail,
        meter: null
      },
      {
        id: "gremir",
        title: "Grêmio x Mirassol (Duelo Direto)",
        status: c4Status,
        badge: c4Badge,
        summary: greAhead && mirAhead
          ? "Ambos à frente do Corinthians na tabela"
          : "Empate ou vitória do Mirassol elimina o Grêmio",
        detail: c4Detail,
        meter: null
      },
      {
        id: "vit",
        title: "Vasco x Vitória (Critério Vitórias)",
        status: c5Status,
        badge: c5Badge,
        summary: corRow.p > vitRow.p ? "Superado na pontuação" : `Vitória tem ${vitRow.v}V contra ${corRow.v}V do Timão`,
        detail: c5Detail,
        meter: null
      }
    ];
  }

  // ==========================
  // RENDERING
  // ==========================
  function renderAll() {
    const isSimulator = false;
    const matchesMap = getActiveMatches();
    const standings = computeStandings(matchesMap, isSimulator);
    const analysis = analyzeCorinthiansStatus(standings, matchesMap, isSimulator);

    renderHeaderControls();
    renderHero(analysis, matchesMap["4936-874"]);
    renderConditions(analysis.conditions);
    renderMatches(matchesMap, standings, isSimulator);
    renderStandingsTable(standings, analysis.corRow);
    renderEventsFeed(matchesMap, isSimulator);
    renderSyncStatus();
  }

  function renderHeaderControls() {
    const btnSound = document.getElementById("btn-sound");
    if (btnSound) {
      btnSound.classList.toggle("active", state.soundEnabled);
      btnSound.textContent = state.soundEnabled ? "🔊" : "🔇";
      btnSound.title = state.soundEnabled ? "Desativar alerta sonoro de gol" : "Ativar alerta sonoro quando sair gol";
    }
  }

  function renderSyncStatus() {
    const dot = document.getElementById("sync-dot");
    const text = document.getElementById("sync-text");
    const bar = document.getElementById("sync-progress");
    if (!dot || !text || !bar) return;

    if (state.mode === "simulator") {
      dot.className = "sync-dot sim";
      text.textContent = "Modo Simulador (Tempo real pausado)";
      bar.style.width = "100%";
      return;
    }

    if (state.isFetching) {
      dot.className = "sync-dot fetching";
      text.textContent = "Atualizando dados ESPN...";
      return;
    }

    if (state.lastError) {
      dot.className = "sync-dot error";
      text.textContent = `Falha na última coleta (${state.lastError}) — usando base`;
    } else if (state.lastSuccessAt) {
      dot.className = "sync-dot ok";
      text.textContent = `Ao vivo • Atualizado ${formatTime(state.lastSuccessAt)}`;
    } else {
      dot.className = "sync-dot";
      text.textContent = "Conectando à API ESPN...";
    }

    const remaining = Math.max(0, state.nextPollAt - Date.now());
    const pct = Math.min(100, Math.max(0, ((POLL_INTERVAL_MS - remaining) / POLL_INTERVAL_MS) * 100));
    bar.style.width = `${pct.toFixed(1)}%`;
  }

  function renderSimulatorToolbar(isSimulator) {
    const toolbar = document.getElementById("simulator-toolbar");
    const invite = document.getElementById("prematch-sim-invite");
    const presetsEl = document.getElementById("sim-presets");
    const finalToggle = document.getElementById("sim-final-toggle");

    if (toolbar) toolbar.hidden = !isSimulator;
    if (invite) {
      const corLive = state.liveMatches["4936-874"];
      const isPrematchLive = !isSimulator && corLive && corLive.state === "pre";
      invite.hidden = !isPrematchLive;
    }

    if (finalToggle) {
      finalToggle.checked = state.simTreatAsFinal;
    }

    if (presetsEl && isSimulator) {
      presetsEl.innerHTML = DATA.SIMULATOR_PRESETS.map((p) => {
        const activeClass = state.activePresetId === p.id ? "active" : "";
        return `
          <button type="button" class="preset-btn ${activeClass}" data-preset="${p.id}" title="${escapeHtml(p.description)}">
            ${escapeHtml(p.label)}
          </button>
        `;
      }).join("");
    }
  }

  function renderHero(analysis, corMatch) {
    const hero = document.getElementById("hero-panel");
    if (!hero) return;

    hero.className = `hero-panel theme-${analysis.theme}`;

    const badge = document.getElementById("hero-badge");
    const mood = document.getElementById("hero-mood");
    const headline = document.getElementById("hero-headline");
    const subtext = document.getElementById("hero-subtext");
    const kpiPos = document.getElementById("kpi-pos");
    const kpiPts = document.getElementById("kpi-pts");
    const kpiWins = document.getElementById("kpi-wins");
    const kpiSg = document.getElementById("kpi-sg");
    const gaugeText = document.getElementById("rivals-gauge-text");
    const gaugeFill = document.getElementById("rivals-gauge-fill");

    const { corRow, rivalsAheadCount } = analysis;

    badge.textContent = analysis.badgeText;
    if (mood) mood.textContent = analysis.moodText;
    headline.textContent = analysis.headline;
    subtext.textContent = analysis.subtext;

    kpiPos.textContent = `${corRow.rank}º`;
    kpiPts.textContent = String(corRow.p);
    kpiWins.textContent = String(corRow.v);
    kpiSg.textContent = formatSigned(corRow.sg);

    const pct = Math.min(100, (rivalsAheadCount / 4) * 100);
    gaugeFill.style.width = `${pct}%`;
    gaugeText.textContent = `${rivalsAheadCount} / 4 para cair`;

    // Spotlight Remo x Corinthians
    const homeTeam = teamBaseMap.get(corMatch.homeId);
    const awayTeam = teamBaseMap.get(corMatch.awayId);

    document.getElementById("spot-clock").textContent = formatMatchClockLabel(corMatch);
    document.getElementById("spot-clock").className = `match-clock state-${corMatch.state}`;
    document.getElementById("spot-venue").textContent = corMatch.venue;
    document.getElementById("spot-home-logo").src = homeTeam.logo;
    document.getElementById("spot-home-name").textContent = homeTeam.shortName;
    document.getElementById("spot-away-logo").src = awayTeam.logo;
    document.getElementById("spot-away-name").textContent = awayTeam.shortName;
    document.getElementById("spot-home-score").textContent = corMatch.state === "pre" ? "-" : String(corMatch.homeScore);
    document.getElementById("spot-away-score").textContent = corMatch.state === "pre" ? "-" : String(corMatch.awayScore);

    const countdownBox = document.getElementById("spot-countdown");
    if (corMatch.state === "pre") {
      countdownBox.hidden = false;
      updateCountdownText();
    } else {
      countdownBox.hidden = true;
    }

    const spotEvents = document.getElementById("spot-events");
    if (corMatch.events && corMatch.events.length > 0) {
      spotEvents.hidden = false;
      spotEvents.innerHTML = corMatch.events
        .map((ev) => {
          const t = teamBaseMap.get(ev.teamId);
          const icon = ev.type === "goal" ? "⚽" : "🟥";
          return `<span class="spot-event-pill">${icon} ${escapeHtml(ev.minute)} ${escapeHtml(ev.playerName)} (${t ? t.abbr : ""})</span>`;
        })
        .join("");
    } else {
      spotEvents.hidden = true;
      spotEvents.innerHTML = "";
    }
  }

  function renderConditions(conditions) {
    const grid = document.getElementById("conditions-grid");
    if (!grid) return;

    const statusIconMap = { ok: "✅", warn: "⚠️", danger: "🚨" };

    grid.innerHTML = conditions
      .map((c) => {
        const icon = statusIconMap[c.status] || "ℹ️";
        const meterHtml = c.meter
          ? `
            <div class="sg-meter">
              <div class="sg-meter-labels">
                <span>${escapeHtml(c.meter.leftLabel)}</span>
                <span class="sg-gap-chip">${escapeHtml(c.meter.gapText)}</span>
                <span>${escapeHtml(c.meter.rightLabel)}</span>
              </div>
              <div class="sg-meter-track">
                <div class="sg-meter-fill" style="width:${c.meter.pct}%"></div>
              </div>
            </div>
          `
          : "";

        return `
          <details class="cond-accordion cond-${c.status}">
            <summary class="cond-summary">
              <div class="cond-sum-left">
                <span class="cond-icon" aria-hidden="true">${icon}</span>
                <div class="cond-sum-text">
                  <span class="cond-title">${escapeHtml(c.title)}</span>
                  <span class="cond-short">${escapeHtml(c.summary)}</span>
                </div>
              </div>
              <div class="cond-sum-right">
                <span class="cond-badge">${escapeHtml(c.badge)}</span>
                <span class="cond-chevron" aria-hidden="true">▾</span>
              </div>
            </summary>
            <div class="cond-body">
              <p class="cond-detail">${escapeHtml(c.detail)}</p>
              ${meterHtml}
            </div>
          </details>
        `;
      })
      .join("");
  }

  function renderMatches(matchesMap, standings, isSimulator) {
    const rankMap = new Map(standings.map((t) => [t.id, t]));
    const corRow = rankMap.get(DATA.CORINTHIANS_ID);
    const allMatches = Object.values(matchesMap).sort((a, b) => a.priority - b.priority);
    const keyMatches = allMatches.filter((m) => m.isKey && !m.isCorinthians);
    const otherMatches = allMatches.filter((m) => !m.isKey);

    const keyGrid = document.getElementById("key-matches-grid");
    const otherGrid = document.getElementById("other-matches-grid");
    const otherWrap = document.getElementById("other-matches-wrap");
    const btnToggleOthers = document.getElementById("btn-toggle-others");

    keyGrid.innerHTML = keyMatches.map((m) => renderMatchCardHtml(m, rankMap, corRow, isSimulator)).join("");
    otherGrid.innerHTML = otherMatches.map((m) => renderMatchCardHtml(m, rankMap, corRow, isSimulator)).join("");

    if (otherWrap && btnToggleOthers) {
      otherWrap.hidden = !state.showOtherMatches;
      btnToggleOthers.textContent = state.showOtherMatches
        ? "Ocultar outros 5 jogos da rodada ▲"
        : "Ver outros 5 jogos da 38ª rodada ▼";
    }
  }

  function getMatchImpact(m, rankMap, corRow) {
    if (!m.isKey || !corRow) return null;

    if (m.key === "2022-1936") {
      const intRow = rankMap.get("1936");
      if (corRow.p >= 45) return { tone: "good", text: "✅ Sem risco — Timão acima de 44 pts" };
      if (intRow.rank < corRow.rank) return { tone: "danger", text: "🚨 Inter ultrapassou o Timão!" };
      if (m.state === "post" && intRow.p < 44) return { tone: "good", text: "✅ Inter encerrado sem alcançar o COR" };
      if (m.state === "in" && m.awayScore > m.homeScore) {
        return { tone: "warn", text: `⚠️ Inter vence — faltam +${Math.max(1, corRow.sg - intRow.sg)} no SG` };
      }
      if (m.state === "in") return { tone: "good", text: "✅ Placar ajuda — Inter fora de alcance" };
      return { tone: "info", text: "🛡️ Inter precisa vencer e tirar 7+ gols no SG" };
    }

    if (m.key === "6273-9169") {
      const greRow = rankMap.get("6273");
      const mirRow = rankMap.get("9169");
      if (corRow.p >= 45) return { tone: "good", text: "✅ Sem risco — Timão acima de 44 pts" };
      if (greRow.rank < corRow.rank && mirRow.rank < corRow.rank) {
        return { tone: "danger", text: "🚨 Grêmio e Mirassol ambos à frente!" };
      }
      if (greRow.rank < corRow.rank) return { tone: "warn", text: "⚠️ Grêmio passou o Timão no saldo" };
      if (m.state !== "pre" && m.homeScore <= m.awayScore) {
        return { tone: "good", text: "✅ Ajuda: Grêmio não alcança 44 pts" };
      }
      if (m.state === "in" && m.homeScore > m.awayScore) {
        return { tone: "warn", text: `⚠️ Grêmio vence — faltam +${Math.max(1, corRow.sg - greRow.sg)} no SG` };
      }
      return { tone: "info", text: "🔥 Duelo direto: empate ou Mirassol elimina o Grêmio" };
    }

    if (m.key === "2674-6086") {
      const botRow = rankMap.get("6086");
      if (botRow.rank < corRow.rank) return { tone: "warn", text: `⚠️ Botafogo passou o Timão (${botRow.p} pts)` };
      if (m.state === "post") return { tone: "good", text: "✅ Botafogo terminou atrás do COR" };
      if (m.state === "in") return { tone: "good", text: "✅ Placar ajuda — Botafogo atrás" };
      return { tone: "info", text: "👀 Botafogo só passa se vencer na Vila" };
    }

    if (m.key === "3454-3457") {
      const vitRow = rankMap.get("3457");
      if (corRow.p > vitRow.p) return { tone: "good", text: "✅ Timão superou o Vitória nos pontos" };
      if (vitRow.rank < corRow.rank) return { tone: "info", text: `ℹ️ Vitória à frente pelo critério de vitórias (${vitRow.v}V)` };
      return { tone: "good", text: "✅ Timão à frente do Vitória" };
    }

    return null;
  }

  function renderMatchCardHtml(m, rankMap, corRow, isSimulator) {
    const home = rankMap.get(m.homeId) || teamBaseMap.get(m.homeId);
    const away = rankMap.get(m.awayId) || teamBaseMap.get(m.awayId);
    const showScore = isSimulator || m.state !== "pre";
    const impact = getMatchImpact(m, rankMap, corRow);

    const homeHighlight = DATA.RELEGATION_CONTENDERS.includes(m.homeId) ? "is-contender" : "";
    const awayHighlight = DATA.RELEGATION_CONTENDERS.includes(m.awayId) ? "is-contender" : "";
    const cardClasses = [
      "match-card",
      m.isCorinthians ? "match-corinthians" : "",
      m.state === "in" ? "match-live" : ""
    ]
      .filter(Boolean)
      .join(" ");

    const impactHtml = impact
      ? `<div class="match-impact-pill impact-${impact.tone}">${escapeHtml(impact.text)}</div>`
      : "";

    const eventsHtml =
      !isSimulator && m.events && m.events.length > 0
        ? `<div class="match-events-mini">${m.events
            .slice(-4)
            .map((ev) => {
              const t = teamBaseMap.get(ev.teamId);
              const icon = ev.type === "goal" ? "⚽" : "🟥";
              return `<span>${icon} ${escapeHtml(ev.minute)} ${escapeHtml(ev.playerName)} (${t ? t.abbr : ""})</span>`;
            })
            .join("")}</div>`
        : "";

    return `
      <article class="${cardClasses}">
        <div class="match-card-top">
          <span class="match-importance ${m.isKey ? "is-key" : ""}">${escapeHtml(m.importanceLabel)}</span>
          <span class="match-clock state-${m.state}">${escapeHtml(formatMatchClockLabel(m))}</span>
        </div>

        <div class="match-scoreboard">
          <div class="match-team ${homeHighlight}">
            <img src="${home.logo}" alt="${escapeHtml(home.shortName)}" loading="lazy" />
            <div class="match-team-meta">
              <span class="team-abbr">${escapeHtml(home.abbr)}</span>
              <span class="team-rank-tag">${home.rank}º • ${home.p}p</span>
            </div>
          </div>

          <div class="match-score-box">
            <span class="score-num">${showScore ? m.homeScore : "–"}</span>
            <span class="score-x">×</span>
            <span class="score-num">${showScore ? m.awayScore : "–"}</span>
          </div>

          <div class="match-team away ${awayHighlight}">
            <div class="match-team-meta">
              <span class="team-abbr">${escapeHtml(away.abbr)}</span>
              <span class="team-rank-tag">${away.rank}º • ${away.p}p</span>
            </div>
            <img src="${away.logo}" alt="${escapeHtml(away.shortName)}" loading="lazy" />
          </div>
        </div>

        ${impactHtml}
        <div class="match-venue">${escapeHtml(m.venue)}</div>
        ${eventsHtml}
      </article>
    `;
  }

  function renderStandingsTable(standings, corRow) {
    const tableEl = document.getElementById("standings-table");
    const tbody = document.getElementById("standings-tbody");
    const btnZ4 = document.getElementById("btn-tab-z4");
    const btnAll = document.getElementById("btn-tab-all");
    const btnCols = document.getElementById("btn-toggle-cols");

    if (btnZ4 && btnAll) {
      btnZ4.classList.toggle("active", state.tableFilter === "z4");
      btnAll.classList.toggle("active", state.tableFilter === "all");
    }

    if (tableEl) {
      tableEl.classList.toggle("show-extra-cols", state.showExtraCols);
    }
    if (btnCols) {
      btnCols.textContent = state.showExtraCols ? "− Colunas" : "+ Colunas";
      btnCols.setAttribute("aria-expanded", String(state.showExtraCols));
    }

    const visibleRows = state.tableFilter === "z4" ? standings.filter((r) => r.rank >= 12) : standings;

    tbody.innerHTML = visibleRows
      .map((row) => {
        const isCor = row.id === DATA.CORINTHIANS_ID;
        const isZ4 = row.rank >= 17;
        const isContender = DATA.RELEGATION_CONTENDERS.includes(row.id);

        const trClasses = [
          isCor ? "row-corinthians" : "",
          isZ4 ? "row-z4" : "",
          row.rank === 17 ? "row-z4-cutoff" : "",
          !isCor && isContender ? "row-contender" : ""
        ]
          .filter(Boolean)
          .join(" ");

        let deltaHtml = `<span class="delta-flat">•</span>`;
        if (row.rankDelta > 0) deltaHtml = `<span class="delta-up">▲${row.rankDelta}</span>`;
        else if (row.rankDelta < 0) deltaHtml = `<span class="delta-down">▼${Math.abs(row.rankDelta)}</span>`;

        let statusPill = "";
        if (isCor) {
          statusPill = isZ4
            ? `<span class="status-tag tag-danger">NO Z-4</span>`
            : `<span class="status-tag tag-cor">TIMÃO</span>`;
        } else if (row.rank >= 19) {
          statusPill = `<span class="status-tag tag-relegated">Rebaixado</span>`;
        } else if (isZ4) {
          statusPill = `<span class="status-tag tag-danger">Z-4</span>`;
        } else if (row.rank <= 4) {
          statusPill = `<span class="status-tag tag-lib">G-4</span>`;
        }

        const noteHtml = row.tiebreakNote ? `<div class="tiebreak-note">${escapeHtml(row.tiebreakNote)}</div>` : "";

        return `
          <tr class="${trClasses}">
            <td class="col-rank">${row.rank}º</td>
            <td class="col-delta">${deltaHtml}</td>
            <td class="col-team">
              <div class="team-cell">
                <img src="${row.logo}" alt="${escapeHtml(row.shortName)}" loading="lazy" />
                <div>
                  <span class="team-cell-name">${escapeHtml(row.shortName)}</span>
                  ${statusPill}
                  ${noteHtml}
                </div>
              </div>
            </td>
            <td class="col-pts"><strong>${row.p}</strong></td>
            <td class="col-extra">${row.j}</td>
            <td>${row.v}</td>
            <td class="col-extra">${row.e}</td>
            <td class="col-extra">${row.d}</td>
            <td>${row.gp}</td>
            <td class="col-extra">${row.gc}</td>
            <td class="col-sg ${row.sg < 0 ? "neg" : row.sg > 0 ? "pos" : ""}">${formatSigned(row.sg)}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderEventsFeed(matchesMap, isSimulator) {
    const feed = document.getElementById("events-feed");
    if (!feed) return;

    if (isSimulator) {
      feed.innerHTML = `<div class="feed-empty">Modo Simulador ativo. Volte para <strong>Ao Vivo</strong> para acompanhar os gols e cartões em tempo real da ESPN.</div>`;
      return;
    }

    const allEvents = [];
    for (const m of Object.values(matchesMap)) {
      if (!m.isKey || !m.events) continue;
      for (const ev of m.events) {
        allEvents.push({ match: m, ev });
      }
    }

    if (allEvents.length === 0) {
      const corState = matchesMap["4936-874"].state;
      feed.innerHTML =
        corState === "pre"
          ? `<div class="feed-empty">Os jogos decisivos começam hoje às <strong>21h30 (BRT)</strong>. Os gols e cartões dos 5 jogos-chave aparecerão aqui automaticamente.</div>`
          : `<div class="feed-empty">Nenhum gol ou expulsão registrado nos 5 jogos decisivos até o momento.</div>`;
      return;
    }

    allEvents.sort((a, b) => b.ev.clockValue - a.ev.clockValue);

    feed.innerHTML = allEvents
      .map(({ match, ev }) => {
        const home = teamBaseMap.get(match.homeId);
        const away = teamBaseMap.get(match.awayId);
        const team = teamBaseMap.get(ev.teamId);
        const icon = ev.type === "goal" ? "⚽" : "🟥";
        const typeLabel = ev.type === "goal" ? "GOL" : "CARTÃO VERMELHO";

        return `
          <div class="feed-item ${match.isCorinthians ? "feed-cor" : ""}">
            <div class="feed-minute">${escapeHtml(ev.minute || "•")}</div>
            <div class="feed-body">
              <div class="feed-title">${icon} <strong>${typeLabel}</strong> — ${escapeHtml(ev.playerName)} (${team ? escapeHtml(team.shortName) : ""})</div>
              <div class="feed-match">${escapeHtml(home.abbr)} ${match.homeScore} × ${match.awayScore} ${escapeHtml(away.abbr)}</div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // ==========================
  // COUNTDOWN, TOASTS & AUDIO
  // ==========================
  function updateCountdownText() {
    const el = document.getElementById("spot-countdown-val");
    if (!el) return;

    const targetMs = Date.parse(DATA.KICKOFF_ISO);
    const diff = targetMs - Date.now();
    if (diff <= 0) {
      el.textContent = "Aguardando apito inicial";
      return;
    }

    const totalSec = Math.floor(diff / 1000);
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    el.textContent = `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  }

  function pushToast(title, body, variant) {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const div = document.createElement("div");
    div.className = `toast-card toast-${variant || "alert"}`;
    div.innerHTML = `<div class="toast-title">${escapeHtml(title)}</div><div class="toast-body">${escapeHtml(body)}</div>`;
    container.appendChild(div);

    setTimeout(() => {
      div.classList.add("leaving");
      setTimeout(() => div.remove(), 350);
    }, 6500);
  }

  function playGoalChime() {
    if (!state.soundEnabled) return;
    try {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();

      const now = audioCtx.currentTime;
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.001, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.28);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.3);
      });
    } catch (_) {
      // Ignora bloqueio de áudio automático
    }
  }

  // ==========================
  // SIMULATOR ACTIONS
  // ==========================
  function enterSimulator(presetId) {
    state.mode = "simulator";
    if (presetId) {
      applyPreset(presetId);
    } else {
      // Copia placares atuais (se já ao vivo) ou zera para 0x0
      state.simMatches = cloneMatches(state.liveMatches);
      state.activePresetId = null;
      renderAll();
    }
  }

  function exitSimulator() {
    state.mode = "live";
    state.nextPollAt = Date.now() + POLL_INTERVAL_MS;
    renderAll();
    fetchScoreboard();
  }

  function applyPreset(presetId) {
    const preset = DATA.SIMULATOR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    state.mode = "simulator";
    state.activePresetId = preset.id;
    state.simMatches = createInitialMatches("sim");

    for (const [key, pair] of Object.entries(preset.scores)) {
      if (state.simMatches[key]) {
        state.simMatches[key].homeScore = pair[0];
        state.simMatches[key].awayScore = pair[1];
      }
    }
    renderAll();
  }

  function adjustSimGoal(matchKey, side, delta) {
    if (state.mode !== "simulator") return;
    const m = state.simMatches[matchKey];
    if (!m) return;

    state.activePresetId = null;
    if (side === "home") {
      m.homeScore = Math.max(0, m.homeScore + delta);
    } else {
      m.awayScore = Math.max(0, m.awayScore + delta);
    }
    renderAll();
  }

  // ==========================
  // HELPERS
  // ==========================
  function formatMatchClockLabel(m) {
    if (state.mode === "simulator") {
      return state.simTreatAsFinal ? "FIM (SIM)" : "SIMULADO";
    }
    if (m.state === "in") return `● ${m.displayClock}`;
    if (m.state === "post") return "ENCERRADO";
    return "HOJE 21:30";
  }

  function formatSigned(num) {
    if (num > 0) return `+${num}`;
    return String(num);
  }

  function formatTime(date) {
    return date.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ==========================
  // EVENT BINDING & BOOTSTRAP
  // ==========================
  function bindEvents() {
    document.getElementById("btn-refresh").addEventListener("click", () => {
      fetchScoreboard();
    });

    document.getElementById("btn-sound").addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      if (state.soundEnabled) playGoalChime();
      renderHeaderControls();
    });

    document.getElementById("btn-toggle-others").addEventListener("click", () => {
      state.showOtherMatches = !state.showOtherMatches;
      renderAll();
    });

    document.getElementById("btn-tab-z4").addEventListener("click", () => {
      state.tableFilter = "z4";
      renderAll();
    });

    document.getElementById("btn-tab-all").addEventListener("click", () => {
      state.tableFilter = "all";
      renderAll();
    });

    const btnCols = document.getElementById("btn-toggle-cols");
    if (btnCols) {
      btnCols.addEventListener("click", () => {
        state.showExtraCols = !state.showExtraCols;
        renderAll();
      });
    }
  }

  function startTimers() {
    if (pollTimerId) clearInterval(pollTimerId);
    if (tickTimerId) clearInterval(tickTimerId);

    pollTimerId = setInterval(() => {
      if (state.mode === "live") {
        fetchScoreboard();
      }
    }, POLL_INTERVAL_MS);

    tickTimerId = setInterval(() => {
      renderSyncStatus();
      updateCountdownText();
    }, 1000);
  }

  function init() {
    bindEvents();
    renderAll();
    fetchScoreboard();
    startTimers();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);
