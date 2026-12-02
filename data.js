(function (global) {
  "use strict";

  const KICKOFF_ISO = "2026-12-03T00:30:00Z"; // 02/12/2026 às 21:30 BRT
  const CORINTHIANS_ID = "874";
  const RELEGATION_CONTENDERS = ["3457", "874", "9169", "6086", "1936", "6273"];

  const logoUrl = (id) => `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png`;

  const PRE_ROUND_38_STANDINGS = [
    { id: "819", abbr: "FLA", name: "Flamengo", shortName: "Flamengo", baseRank: 1, j: 37, p: 81, v: 24, e: 9, d: 4, gp: 76, gc: 33, sg: 43, logo: logoUrl("819") },
    { id: "2029", abbr: "PAL", name: "Palmeiras", shortName: "Palmeiras", baseRank: 2, j: 37, p: 74, v: 21, e: 11, d: 5, gp: 64, gc: 29, sg: 35, logo: logoUrl("2029") },
    { id: "2022", abbr: "CRU", name: "Cruzeiro", shortName: "Cruzeiro", baseRank: 3, j: 37, p: 69, v: 21, e: 6, d: 10, gp: 60, gc: 50, sg: 10, logo: logoUrl("2022") },
    { id: "3445", abbr: "FLU", name: "Fluminense", shortName: "Fluminense", baseRank: 4, j: 37, p: 63, v: 18, e: 9, d: 10, gp: 57, gc: 43, sg: 14, logo: logoUrl("3445") },
    { id: "3458", abbr: "CAP", name: "Athletico Paranaense", shortName: "Athletico-PR", baseRank: 5, j: 37, p: 57, v: 16, e: 9, d: 12, gp: 56, gc: 50, sg: 6, logo: logoUrl("3458") },
    { id: "9967", abbr: "BAH", name: "Bahia", shortName: "Bahia", baseRank: 6, j: 37, p: 57, v: 15, e: 12, d: 10, gp: 52, gc: 47, sg: 5, logo: logoUrl("9967") },
    { id: "2674", abbr: "SAN", name: "Santos", shortName: "Santos", baseRank: 7, j: 37, p: 53, v: 14, e: 11, d: 12, gp: 54, gc: 53, sg: 1, logo: logoUrl("2674") },
    { id: "7632", abbr: "CAM", name: "Atlético-MG", shortName: "Atlético-MG", baseRank: 8, j: 37, p: 52, v: 14, e: 10, d: 13, gp: 45, gc: 43, sg: 2, logo: logoUrl("7632") },
    { id: "6079", abbr: "BRA", name: "Red Bull Bragantino", shortName: "Bragantino", baseRank: 9, j: 37, p: 50, v: 14, e: 8, d: 15, gp: 46, gc: 42, sg: 4, logo: logoUrl("6079") },
    { id: "3454", abbr: "VAS", name: "Vasco da Gama", shortName: "Vasco", baseRank: 10, j: 37, p: 50, v: 14, e: 8, d: 15, gp: 49, gc: 52, sg: -3, logo: logoUrl("3454") },
    { id: "2026", abbr: "SAO", name: "São Paulo", shortName: "São Paulo", baseRank: 11, j: 37, p: 48, v: 13, e: 9, d: 15, gp: 43, gc: 42, sg: 1, logo: logoUrl("2026") },
    { id: "3456", abbr: "CFC", name: "Coritiba", shortName: "Coritiba", baseRank: 12, j: 37, p: 46, v: 12, e: 10, d: 15, gp: 43, gc: 54, sg: -11, logo: logoUrl("3456") },
    { id: "3457", abbr: "VIT", name: "Vitória", shortName: "Vitória", baseRank: 13, j: 37, p: 44, v: 12, e: 8, d: 17, gp: 44, gc: 57, sg: -13, logo: logoUrl("3457") },
    { id: "874", abbr: "COR", name: "Corinthians", shortName: "Corinthians", baseRank: 14, j: 37, p: 44, v: 11, e: 11, d: 15, gp: 44, gc: 44, sg: 0, logo: logoUrl("874") },
    { id: "9169", abbr: "MIR", name: "Mirassol", shortName: "Mirassol", baseRank: 15, j: 37, p: 44, v: 11, e: 11, d: 15, gp: 42, gc: 49, sg: -7, logo: logoUrl("9169") },
    { id: "6086", abbr: "BOT", name: "Botafogo", shortName: "Botafogo", baseRank: 16, j: 37, p: 43, v: 11, e: 10, d: 16, gp: 48, gc: 60, sg: -12, logo: logoUrl("6086") },
    { id: "1936", abbr: "INT", name: "Internacional", shortName: "Internacional", baseRank: 17, j: 37, p: 41, v: 10, e: 11, d: 16, gp: 42, gc: 49, sg: -7, logo: logoUrl("1936") },
    { id: "6273", abbr: "GRE", name: "Grêmio", shortName: "Grêmio", baseRank: 18, j: 37, p: 41, v: 10, e: 11, d: 16, gp: 41, gc: 50, sg: -9, logo: logoUrl("6273") },
    { id: "4936", abbr: "REMO", name: "Remo", shortName: "Remo", baseRank: 19, j: 37, p: 32, v: 7, e: 11, d: 19, gp: 42, gc: 64, sg: -22, logo: logoUrl("4936") },
    { id: "9318", abbr: "CHA", name: "Chapecoense", shortName: "Chapecoense", baseRank: 20, j: 37, p: 24, v: 5, e: 9, d: 23, gp: 37, gc: 74, sg: -37, logo: logoUrl("9318") }
  ];

  const ROUND_38_FIXTURES = [
    {
      key: "4936-874",
      homeId: "4936",
      awayId: "874",
      venue: "Mangueirão, Belém",
      isKey: true,
      isCorinthians: true,
      isDirectDuel: false,
      priority: 1,
      importanceLabel: "JOGO DO TIMÃO"
    },
    {
      key: "2022-1936",
      homeId: "2022",
      awayId: "1936",
      venue: "Mineirão, Belo Horizonte",
      isKey: true,
      isCorinthians: false,
      isDirectDuel: false,
      priority: 2,
      importanceLabel: "AMEAÇA DO INTER"
    },
    {
      key: "6273-9169",
      homeId: "6273",
      awayId: "9169",
      venue: "Arena do Grêmio, Porto Alegre",
      isKey: true,
      isCorinthians: false,
      isDirectDuel: true,
      priority: 3,
      importanceLabel: "CONFRONTO DIRETO"
    },
    {
      key: "2674-6086",
      homeId: "2674",
      awayId: "6086",
      venue: "Vila Belmiro, Santos",
      isKey: true,
      isCorinthians: false,
      isDirectDuel: false,
      priority: 4,
      importanceLabel: "AMEAÇA DO BOTAFOGO"
    },
    {
      key: "3454-3457",
      homeId: "3454",
      awayId: "3457",
      venue: "São Januário, Rio de Janeiro",
      isKey: true,
      isCorinthians: false,
      isDirectDuel: false,
      priority: 5,
      importanceLabel: "CRITÉRIO DE VITÓRIAS"
    },
    {
      key: "3458-2026",
      homeId: "3458",
      awayId: "2026",
      venue: "Ligga Arena, Curitiba",
      isKey: false,
      isCorinthians: false,
      isDirectDuel: false,
      priority: 6,
      importanceLabel: "Meio de tabela"
    },
    {
      key: "9967-7632",
      homeId: "9967",
      awayId: "7632",
      venue: "Arena Fonte Nova, Salvador",
      isKey: false,
      isCorinthians: false,
      isDirectDuel: false,
      priority: 7,
      importanceLabel: "G-6 / Sul-Americana"
    },
    {
      key: "819-9318",
      homeId: "819",
      awayId: "9318",
      venue: "Maracanã, Rio de Janeiro",
      isKey: false,
      isCorinthians: false,
      isDirectDuel: false,
      priority: 8,
      importanceLabel: "Campeão x Rebaixado"
    },
    {
      key: "2029-3456",
      homeId: "2029",
      awayId: "3456",
      venue: "Allianz Parque, São Paulo",
      isKey: false,
      isCorinthians: false,
      isDirectDuel: false,
      priority: 9,
      importanceLabel: "Parte superior"
    },
    {
      key: "6079-3445",
      homeId: "6079",
      awayId: "3445",
      venue: "Nabi Abi Chedid, Bragança Paulista",
      isKey: false,
      isCorinthians: false,
      isDirectDuel: false,
      priority: 10,
      importanceLabel: "G-4 / Sul-Americana"
    }
  ];

  // 29 confrontos diretos já encerrados no Brasileirão 2026 entre os 6 envolvidos na briga contra o Z-4.
  // O 30º confronto (Grêmio x Mirassol) acontece nesta 38ª rodada e é somado dinamicamente.
  const H2H_MATCHES_2026 = [
    { home: "1936", away: "3457", hg: 2, ag: 5 },
    { home: "3457", away: "1936", hg: 2, ag: 0 },
    { home: "874", away: "3457", hg: 1, ag: 1 },
    { home: "3457", away: "874", hg: 0, ag: 0 },
    { home: "9169", away: "3457", hg: 2, ag: 2 },
    { home: "3457", away: "9169", hg: 1, ag: 0 },
    { home: "3457", away: "6273", hg: 1, ag: 0 },
    { home: "6273", away: "3457", hg: 2, ag: 0 },
    { home: "3457", away: "6086", hg: 1, ag: 0 },
    { home: "6086", away: "3457", hg: 0, ag: 0 },
    { home: "874", away: "6273", hg: 3, ag: 1 },
    { home: "6273", away: "874", hg: 1, ag: 3 },
    { home: "874", away: "6086", hg: 4, ag: 0 },
    { home: "6086", away: "874", hg: 3, ag: 1 },
    { home: "874", away: "9169", hg: 2, ag: 0 },
    { home: "9169", away: "874", hg: 2, ag: 1 },
    { home: "1936", away: "874", hg: 2, ag: 1 },
    { home: "874", away: "1936", hg: 0, ag: 1 },
    { home: "9169", away: "1936", hg: 2, ag: 0 },
    { home: "1936", away: "9169", hg: 1, ag: 2 },
    { home: "9169", away: "6086", hg: 2, ag: 0 },
    { home: "6086", away: "9169", hg: 3, ag: 2 },
    { home: "9169", away: "6273", hg: 2, ag: 1 },
    { home: "1936", away: "6086", hg: 3, ag: 0 },
    { home: "6086", away: "1936", hg: 2, ag: 2 },
    { home: "6086", away: "6273", hg: 3, ag: 2 },
    { home: "6273", away: "6086", hg: 5, ag: 3 },
    { home: "6273", away: "1936", hg: 1, ag: 1 },
    { home: "1936", away: "6273", hg: 0, ag: 0 }
  ];

  const SIMULATOR_PRESETS = [
    {
      id: "timao_vence",
      label: "Timão Vence",
      description: "Corinthians vence o Remo fora e sela 47 pontos — 100% salvo.",
      scores: {
        "4936-874": [0, 2],
        "2022-1936": [1, 1],
        "6273-9169": [1, 1],
        "2674-6086": [1, 1],
        "3454-3457": [1, 0],
        "3458-2026": [1, 1],
        "9967-7632": [2, 1],
        "819-9318": [3, 0],
        "2029-3456": [2, 0],
        "6079-3445": [1, 1]
      }
    },
    {
      id: "alerta_derrota",
      label: "Derrota com Alerta",
      description: "Timão perde por 2 a 0 e Inter vence por 2 a 0: alerta ligado, mas COR segue fora pelo SG (-2 vs -5).",
      scores: {
        "4936-874": [2, 0],
        "2022-1936": [0, 2],
        "6273-9169": [0, 1],
        "2674-6086": [0, 1],
        "3454-3457": [0, 0],
        "3458-2026": [1, 1],
        "9967-7632": [1, 1],
        "819-9318": [2, 0],
        "2029-3456": [2, 0],
        "6079-3445": [1, 1]
      }
    },
    {
      id: "pesadelo_z4",
      label: "Pesadelo: Z-4 no SG!",
      description: "Goleadas simultâneas: Remo 4x0 COR e CRU 0x4 INT jogam o Timão para 17º no Saldo de Gols!",
      scores: {
        "4936-874": [4, 0],
        "2022-1936": [0, 4],
        "6273-9169": [1, 1],
        "2674-6086": [0, 1],
        "3454-3457": [0, 0],
        "3458-2026": [1, 1],
        "9967-7632": [1, 1],
        "819-9318": [2, 0],
        "2029-3456": [2, 0],
        "6079-3445": [1, 1]
      }
    },
    {
      id: "confronto_direto",
      label: "Empate Exato + Confronto Direto!",
      description: "Remo 5x1 COR e CRU 0x3 INT empatam P=44, V=11, SG=-4 e GP=45 — Inter supera no Confronto Direto!",
      scores: {
        "4936-874": [5, 1],
        "2022-1936": [0, 3],
        "6273-9169": [0, 0],
        "2674-6086": [0, 1],
        "3454-3457": [1, 1],
        "3458-2026": [1, 1],
        "9967-7632": [1, 1],
        "819-9318": [2, 0],
        "2029-3456": [2, 0],
        "6079-3445": [1, 1]
      }
    }
  ];

  global.BR2026_DATA = {
    KICKOFF_ISO,
    CORINTHIANS_ID,
    RELEGATION_CONTENDERS,
    PRE_ROUND_38_STANDINGS,
    ROUND_38_FIXTURES,
    H2H_MATCHES_2026,
    SIMULATOR_PRESETS
  };
})(window);
