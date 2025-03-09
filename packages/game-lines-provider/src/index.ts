import { IAgentRuntime, Memory, Provider, State } from "@elizaos/core";
import axios from "axios";
import { format, addDays } from "date-fns";
import postgres from "postgres";
// Add dotenv config at the top level
import * as dotenv from "dotenv";
import { elizaLogger } from "@elizaos/core";
dotenv.config();

// Initialize database connection
const sql = postgres(process.env.DATABASE_URL || "", {
    ssl: "require",
    max: 10, // connection pool size
    idle_timeout: 20, // seconds
    connect_timeout: 10, // seconds
    max_lifetime: 60 * 30, // 30 minutes
});
/**
 * ------------------------------------------------------------
 * INTERFACES & TYPES
 * ------------------------------------------------------------
 */

interface SportsbookNames {
    [key: number]: string;
}

const SPORTSBOOK_NAMES: SportsbookNames = {
    1: "DraftKings",
    2: "FanDuel",
    4: "BetMGM",
    6: "Circa",
    7: "Pinnacle",
    8: "Bookmaker",
    9: "BetOnline",
    10: "Bovada",
    17: "BetRivers",
    20: "Caesars",
    24: "Hard Rock",
    36: "ESPN Bet",
    72: "PrizePicks",
    73: "Underdog Fantasy",
    78: "Bet365",
    84: "Bookmaker",
    86: "Fanatics",
    89: "NoVig",
    91: "Fliff",
    66: "ProphetX",
    67: "SportTrade",
};

// Define the bet types we care about for full game lines
enum GameBetType {
    Moneyline = 1,
    Spread = 2,
    Total = 3,
    TeamTotal = 4,
}

const GAME_BET_TYPE_LABELS: { [key in GameBetType]: string } = {
    [GameBetType.Moneyline]: "Moneyline",
    [GameBetType.Spread]: "Spread",
    [GameBetType.Total]: "Total",
    [GameBetType.TeamTotal]: "Team Total",
};

interface BetData {
    betTypeId?: number;
    marketSourceId: number;
    modifiedOn: string;
    odds?: number;
    points?: number;
    americanPrice?: number;
    sourceFormat?: number;
}

interface Event {
    eventId: number;
    eventStart: string;
    eventName?: string;
    statusId?: number;
    periodType?: number;
    eventTeams: {
        [key: string]: EventTeam;
    };
    gameOddsMarketSourcesLines: MarketLines;
}

interface EventsByLeague {
    [key: string]: Event[];
}

interface GameLine {
    eventId: number;
    eventStart: string;
    eventName?: string;
    homeTeam?: string;
    awayTeam?: string;
    sportsbookId?: number;
    option: string;
    odds?: number;
    points?: number;
    openingOdds?: number;
    betTypeId?: number;
    modifiedOn?: string;
    side?: "home/under" | "away/over";
    team?: string;
}

interface LineMovement {
    odds?: number;
    points?: number;
    timestamp: string;
    betTypeId?: number;
}

interface GameLineHistory {
    eventId: number;
    movements: {
        [betTypeId: number]: LineMovement[];
    };
}

// Add side index constants
enum SideIndex {
    AwayOrOver = 0,
    HomeOrUnder = 1,
}

enum StatusId {
    Pregame = 1,
    Live = 2,
    Final = 3,
    Delayed = 4,
    Postponed = 5,
    Cancelled = 6,
}

interface MarketLine {
    marketLineId: number;
    marketSourceId: number;
    points: number | null;
    americanPrice: number;
    sourceFormat: number;
    modifiedOn: string;
    statusId?: number;
    betTypeId?: number;
    odds?: number;
}

interface MarketValue {
    [betKey: string]: MarketLine; // bt1, bt2, bt3, bt4
}

interface MarketLines {
    [marketKey: string]: MarketValue; // si{side-index}:ms{market-source-id}:an{alternate-line-index}
}

interface EventTeam {
    id: number;
    rotationNumber: number | null;
    score: number | null;
}

// Update the team mappings to match player props style
const TEAM_NAMES: { [key: string]: string[] } = {
    ATL: ["atlanta", "hawks", "atl"],
    BOS: ["boston", "celtics", "bos"],
    BKN: ["brooklyn", "nets", "bkn"],
    CHA: ["charlotte", "hornets", "cha"],
    CHI: ["chicago", "bulls", "chi"],
    CLE: ["cleveland", "cavaliers", "cavs", "cle"],
    DAL: ["dallas", "mavericks", "mavs", "dal"],
    DEN: ["denver", "nuggets", "den"],
    DET: ["detroit", "pistons", "det"],
    GSW: ["golden state", "warriors", "gsw", "gs"],
    HOU: ["houston", "rockets", "hou"],
    IND: ["indiana", "pacers", "ind"],
    LAC: ["los angeles clippers", "la clippers", "clippers", "lac"],
    LAL: ["los angeles lakers", "la lakers", "lakers", "lal"],
    MEM: ["memphis", "grizzlies", "mem"],
    MIA: ["miami", "heat", "mia"],
    MIL: ["milwaukee", "bucks", "mil"],
    MIN: ["minnesota", "timberwolves", "wolves", "min"],
    NOP: ["new orleans", "pelicans", "nola", "no", "nop"],
    NYK: ["new york", "knicks", "ny", "nyk"],
    OKC: ["oklahoma city", "thunder", "okc"],
    ORL: ["orlando", "magic", "orl"],
    PHI: ["philadelphia", "76ers", "sixers", "phi"],
    PHX: ["phoenix", "suns", "phx"],
    POR: ["portland", "trail blazers", "blazers", "por"],
    SAC: ["sacramento", "kings", "sac"],
    SAS: ["san antonio", "spurs", "sa", "sas"],
    TOR: ["toronto", "raptors", "tor"],
    UTA: ["utah", "jazz", "uta"],
    WAS: ["washington", "wizards", "wsh", "was"],
};

// Add NBA team ID mapping
const NBA_TEAM_IDS: { [key: number]: string } = {
    63: "ATL",
    64: "BOS",
    65: "BKN",
    66: "CHA",
    67: "CHI",
    68: "CLE",
    69: "DAL",
    70: "DEN",
    71: "DET",
    72: "GSW",
    73: "HOU",
    74: "IND",
    75: "LAC",
    76: "LAL",
    77: "MEM",
    78: "MIA",
    79: "MIL",
    80: "MIN",
    81: "NOP",
    82: "NYK",
    83: "OKC",
    84: "ORL",
    85: "PHI",
    86: "PHX",
    87: "POR",
    88: "SAC",
    89: "SAS",
    90: "TOR",
    91: "UTA",
    92: "WAS",
};

/**
 * ------------------------------------------------------------
 * HELPER FUNCTIONS
 * ------------------------------------------------------------
 */

const toAmericanOdds = (
    odds: number | undefined,
    sourceFormat: number | undefined,
    americanPrice: number | undefined
): number | null => {
    if (americanPrice !== undefined) {
        return americanPrice;
    }
    if (!odds) return null;
    try {
        switch (sourceFormat) {
            case 1: // Already American
                return Math.round(odds);
            case 2: // Decimal odds
                if (odds >= 2.0) {
                    return Math.round((odds - 1) * 100);
                } else if (odds > 1.0) {
                    return Math.round(-100 / (odds - 1));
                }
                return null;
            case 3: // Percent
                const decimalOdds = 100 / odds;
                return toAmericanOdds(decimalOdds, 2, undefined);
            case 4: // Probability (0 to 1)
                const probToDecimal = 1 / odds;
                return toAmericanOdds(probToDecimal, 2, undefined);
            default:
                console.error(
                    `[GameLinesProvider] Unknown odds format: ${sourceFormat}`
                );
                return null;
        }
    } catch (error) {
        console.error(
            `[GameLinesProvider] Error converting odds: ${odds} (format: ${sourceFormat})`,
            error
        );
        return null;
    }
};

const getEstDate = (): Date => {
    const now = new Date();
    return new Date(
        now.toLocaleString("en-US", { timeZone: "America/New_York" })
    );
};

const getEstDateString = (): string => {
    return format(getEstDate(), "yyyy-MM-dd");
};

const getEstDateFromUtc = (utcDateStr: string): string => {
    const utcDate = new Date(utcDateStr);
    const estDate = new Date(
        utcDate.toLocaleString("en-US", { timeZone: "America/New_York" })
    );

    // If it's before 6 AM EST, consider it part of the previous day
    if (estDate.getHours() < 6) {
        estDate.setDate(estDate.getDate() - 1);
    }

    return format(estDate, "yyyy-MM-dd");
};

const normalizeTeamName = (teamName: string): string => {
    // Convert team name to uppercase for consistent matching
    const upperTeam = teamName.toUpperCase();

    // Try to find the team code directly
    if (Object.keys(TEAM_NAMES).includes(upperTeam)) {
        return upperTeam;
    }

    // Look through aliases to find the team
    for (const [code, aliases] of Object.entries(TEAM_NAMES)) {
        if (aliases.some((alias) => alias.toUpperCase() === upperTeam)) {
            return code;
        }
    }

    return teamName.toUpperCase();
};

interface ParsedEventName {
    homeTeam: string;
    awayTeam: string;
}

const parseEventName = (eventName: string): ParsedEventName | null => {
    const parts = eventName.split("@").map((part) => part.trim());
    if (parts.length !== 2) return null;

    const awayTeam = normalizeTeamName(parts[0]);
    const homeTeam = normalizeTeamName(parts[1]);

    return {
        homeTeam,
        awayTeam,
    };
};

/**
 * ------------------------------------------------------------
 * CACHE AND STATE MANAGEMENT
 * ------------------------------------------------------------
 */

// Global cache and polling variables
let lastGameLinesTimestamp = "";
let gameLinesCache: GameLine[] = [];
let lastPollTime = 0;
const POLL_INTERVAL = 45 * 60 * 1000; // 45 minutes (changed from 2 minutes)

// Track line movements
const lineMovements: Record<string, BetData[]> = {};

const trackLineMovement = (eventId: number, betData: BetData) => {
    const key = `${eventId}:${betData.betTypeId}`;
    if (!lineMovements[key]) {
        lineMovements[key] = [];
    }
    lineMovements[key].push(betData);
};

const getOpeningLine = (
    eventId: number,
    betTypeId: number
): BetData | undefined => {
    const key = `${eventId}:${betTypeId}`;
    const movements = lineMovements[key];
    return movements?.[0];
};

const getCurrentLine = (
    eventId: number,
    betTypeId: number
): BetData | undefined => {
    const key = `${eventId}:${betTypeId}`;
    const movements = lineMovements[key];
    return movements?.[movements.length - 1];
};

// Add history cache interface
interface GameHistoryCache {
    [eventId: string]: {
        eventName: string;
        homeTeam: string;
        awayTeam: string;
        betTypes: {
            [betType: number]: {
                lineMovements: {
                    points: number;
                    odds: number;
                    timestamp: string;
                    sportsbookId: number;
                }[];
            };
        };
    };
}

// Add cache variables
const gameHistoryCache: GameHistoryCache = {};
const MOVEMENT_THRESHOLDS = {
    lines: {
        [GameBetType.Spread]: 0.5,
        [GameBetType.Total]: 1.0,
        [GameBetType.TeamTotal]: 1.0,
    },
    prices: {
        cents: 7, // Consider 7 cents of movement significant
    },
};

// Add movement tracking function
const trackGameLineMovement = (line: GameLine) => {
    if (!line.eventId || !line.betTypeId) return;

    const eventKey = line.eventId.toString();
    if (!gameHistoryCache[eventKey]) {
        gameHistoryCache[eventKey] = {
            eventName: line.eventName ?? "Unknown Game",
            homeTeam: line.homeTeam || "",
            awayTeam: line.awayTeam || "",
            betTypes: {},
        };
    }

    if (!gameHistoryCache[eventKey].betTypes[line.betTypeId]) {
        gameHistoryCache[eventKey].betTypes[line.betTypeId] = {
            lineMovements: [],
        };
    }

    const movements =
        gameHistoryCache[eventKey].betTypes[line.betTypeId].lineMovements;
    movements.push({
        points: line.points || 0,
        odds: line.odds || 0,
        timestamp: line.modifiedOn || new Date().toISOString(),
        sportsbookId: line.sportsbookId || 0,
    });

    // Sort movements by timestamp
    movements.sort(
        (a, b) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    // Save updated cache to database
    saveGameHistoryToDb().catch((error) =>
        elizaLogger.error("Failed to save game history:", error)
    );
};

// Add function to get biggest movers
const getBiggestMovers = (
    betType: GameBetType,
    minutes: number = 60,
    limit: number = 10
): {
    eventName: string;
    lineMovement?: {
        movement: number;
        oldLine: number;
        newLine: number;
    };
    priceMovement?: {
        movement: number;
        oldPrice: number;
        newPrice: number;
        sportsbook: string;
    };
}[] => {
    const cutoffTime = new Date(Date.now() - minutes * 60 * 1000);
    const lineThreshold = MOVEMENT_THRESHOLDS.lines[betType] || 0;
    const priceThreshold = MOVEMENT_THRESHOLDS.prices.cents;

    return Object.entries(gameHistoryCache)
        .map(([_, history]) => {
            const movements = history.betTypes[betType]?.lineMovements.filter(
                (m) => new Date(m.timestamp) > cutoffTime
            );

            if (!movements || movements.length < 2) return null;

            const oldestMove = movements[0];
            const newestMove = movements[movements.length - 1];

            const lineMovement = newestMove.points - oldestMove.points;
            const priceMovement = Math.abs(newestMove.odds - oldestMove.odds);

            if (
                Math.abs(lineMovement) < lineThreshold &&
                priceMovement < priceThreshold
            )
                return null;

            return {
                eventName: history.eventName,
                ...(Math.abs(lineMovement) >= lineThreshold && {
                    lineMovement: {
                        movement: lineMovement,
                        oldLine: oldestMove.points,
                        newLine: newestMove.points,
                    },
                }),
                ...(priceMovement >= priceThreshold && {
                    priceMovement: {
                        movement: priceMovement,
                        oldPrice: oldestMove.odds,
                        newPrice: newestMove.odds,
                        sportsbook:
                            SPORTSBOOK_NAMES[newestMove.sportsbookId] ||
                            "Unknown",
                    },
                }),
            };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => {
            const aMax = Math.max(
                a.lineMovement ? Math.abs(a.lineMovement.movement) : 0,
                a.priceMovement ? a.priceMovement.movement / 7 : 0
            );
            const bMax = Math.max(
                b.lineMovement ? Math.abs(b.lineMovement.movement) : 0,
                b.priceMovement ? b.priceMovement.movement / 7 : 0
            );
            return bMax - aMax;
        })
        .slice(0, limit);
};

/**
 * ------------------------------------------------------------
 * DATA FETCHING AND PROCESSING
 * ------------------------------------------------------------
 */

const getGameLinesData = async (): Promise<GameLine[]> => {
    try {
        const response = await axios.get(
            `https://partner-api.unabated.com/api/markets/gameOdds`,
            {
                headers: { "x-api-key": process.env.UNABATED_API_KEY },
            }
        );

        const data = response.data;
        const nbaKey = "lg3:pt1:pregame";
        const nbaEvents = data.gameOddsEvents?.[nbaKey] || [];
        const gameLines: GameLine[] = [];

        for (const event of nbaEvents) {
            const eventTeams = event.eventTeams || {};
            const homeTeam = NBA_TEAM_IDS[eventTeams["1"]?.id];
            const awayTeam = NBA_TEAM_IDS[eventTeams["0"]?.id];

            if (!homeTeam || !awayTeam) continue;

            // Process each market line
            Object.entries(event.gameOddsMarketSourcesLines || {}).forEach(
                ([marketKey, marketValue]) => {
                    const [sideInfo, marketSourceInfo] = marketKey.split(":");
                    const sideIndex = parseInt(sideInfo.replace("si", ""));
                    const marketSourceId = parseInt(
                        marketSourceInfo.replace("ms", "")
                    );

                    // Process each bet type
                    Object.entries(
                        marketValue as { [key: string]: MarketLine }
                    ).forEach(([betKey, line]) => {
                        const betTypeId = parseInt(betKey.replace("bt", ""));

                        // Get the appropriate label for this bet type and side
                        const optionLabel = getBetOptionLabel(
                            betTypeId,
                            sideIndex
                        );

                        // Create GameLine object for each valid line
                        if (line && line.statusId !== StatusId.Live) {
                            const gameLine: GameLine = {
                                eventId: event.eventId,
                                eventStart: event.eventStart,
                                eventName: `${awayTeam} @ ${homeTeam}`,
                                homeTeam,
                                awayTeam,
                                sportsbookId: marketSourceId,
                                betTypeId,
                                points: line.points || undefined,
                                odds: line.americanPrice,
                                modifiedOn: line.modifiedOn,
                                option: optionLabel,
                                side:
                                    sideIndex === SideIndex.HomeOrUnder
                                        ? "home/under"
                                        : "away/over",
                            };

                            // Track movement for analysis
                            trackGameLineMovement(gameLine);

                            gameLines.push(gameLine);
                        }
                    });
                }
            );
        }

        // Update cache
        gameLinesCache = gameLines;
        lastPollTime = Date.now();

        return gameLines;
    } catch (error) {
        console.error("[GameLinesProvider] Error fetching game lines:", error);
        return [];
    }
};

// Helper function to get bet option label
const getBetOptionLabel = (betTypeId: number, sideIndex: number): string => {
    switch (betTypeId) {
        case 1: // Moneyline
            return sideIndex === SideIndex.HomeOrUnder ? "Home" : "Away";
        case 2: // Spread
            return sideIndex === SideIndex.HomeOrUnder ? "Home" : "Away";
        case 3: // Total
            return sideIndex === SideIndex.HomeOrUnder ? "Under" : "Over";
        case 4: // Team Total
            return sideIndex === SideIndex.HomeOrUnder ? "Under" : "Over";
        default:
            return "";
    }
};

const pollForGameLinesUpdates = async (): Promise<void> => {
    const timeSinceLastPoll = Date.now() - lastPollTime;
    const minutesRemaining = Math.ceil((POLL_INTERVAL - timeSinceLastPoll) / (60 * 1000));

    if (timeSinceLastPoll >= POLL_INTERVAL) {
        console.log("[GameLinesProvider] Polling for updates after " + Math.floor(timeSinceLastPoll / (60 * 1000)) + " minutes...");

        // Log memory before fetching
        console.log("[GameLinesProvider] Memory before fetching:");
        logMemoryUsage();

        gameLinesCache = await getGameLinesData();
        lastPollTime = Date.now();

        // Log memory after fetching
        console.log("[GameLinesProvider] Memory after fetching:");
        logMemoryUsage();

        console.log(
            `[GameLinesProvider] Cache updated with ${gameLinesCache.length} lines`
        );
    } else if (timeSinceLastPoll > 0) {
        console.log(`[GameLinesProvider] Skipping poll, next update in ${minutesRemaining} minutes`);
    }
};

/**
 * ------------------------------------------------------------
 * QUERY PROCESSING
 * ------------------------------------------------------------
 */

const extractTeamName = (message: string): string | null => {
    const messageWords = message.toLowerCase().split(/\s+/);

    // Try to match team names
    for (const [teamCode, aliases] of Object.entries(TEAM_NAMES)) {
        if (
            aliases.some(
                (alias) =>
                    messageWords.includes(alias) ||
                    message.toLowerCase().includes(alias)
            )
        ) {
            return teamCode;
        }
    }
    return null;
};

const extractSportsbook = (message: string): number | undefined => {
    const lower = message.toLowerCase();

    // Try exact matches first
    for (const [id, name] of Object.entries(SPORTSBOOK_NAMES)) {
        if (lower.includes(name.toLowerCase())) {
            return parseInt(id);
        }
    }

    // Then try common variations
    if (lower.includes("dk") || lower.includes("draftkings")) return 1;
    if (lower.includes("fd") || lower.includes("fanduel")) return 2;
    if (lower.includes("mgm") || lower.includes("betmgm")) return 4;
    if (lower.includes("pinny") || lower.includes("pinnacle")) return 7;
    if (lower.includes("circa")) return 6;
    if (lower.includes("bm") || lower.includes("bookmaker")) return 8;
    if (lower.includes("bol") || lower.includes("betonline")) return 9;
    if (lower.includes("bovada")) return 10;
    if (lower.includes("rivers") || lower.includes("betrivers")) return 17;
    if (lower.includes("czr") || lower.includes("caesars")) return 20;

    return undefined;
};

const extractBetType = (message: string): GameBetType | null => {
    const lower = message.toLowerCase();

    // Check for team totals first (more specific)
    if (
        lower.includes("team total") ||
        lower.includes("team over") ||
        lower.includes("team under")
    ) {
        return GameBetType.TeamTotal;
    }

    // Then check for regular totals
    if (
        lower.includes("total") ||
        lower.includes("over") ||
        lower.includes("under")
    ) {
        return GameBetType.Total;
    }

    // Check for spread related terms
    if (
        lower.includes("spread") ||
        lower.includes("line") ||
        lower.includes("-") ||
        lower.includes("+")
    ) {
        return GameBetType.Spread;
    }

    // Check for moneyline
    if (
        lower.includes("moneyline") ||
        lower.includes("money line") ||
        lower.includes("ml")
    ) {
        return GameBetType.Moneyline;
    }

    return null;
};

const filterGameLinesByTeam = (
    lines: GameLine[],
    teamQuery: string
): GameLine[] => {
    const normalizedQuery = normalizeTeamName(teamQuery);
    return lines.filter((line) => {
        if (!line.eventName) return false;
        const teams = parseEventName(line.eventName);
        if (!teams) return false;
        return (
            teams.homeTeam === normalizedQuery ||
            teams.awayTeam === normalizedQuery
        );
    });
};

const filterGameLinesByBetType = (
    lines: GameLine[],
    betType: GameBetType
): GameLine[] => {
    return lines.filter((line) => {
        // For team totals, we need to check both the betTypeId and make sure it's a team-specific line
        if (betType === GameBetType.TeamTotal) {
            return (
                line.betTypeId === betType && line.option.includes("Team Total")
            );
        }
        return line.betTypeId === betType;
    });
};

const formatGameLines = (lines: GameLine[]): string => {
    if (lines.length === 0) {
        return "No matching lines found.";
    }

    // Group lines by game
    const gameGroups = groupBy(
        lines,
        (line) => line.eventName ?? "Unknown Game"
    );

    let output = "";

    Object.entries(gameGroups).forEach(([gameName, gameLines]) => {
        output += `\n${gameName}\n`;

        // Group by bet type
        const betTypeGroups = groupBy(gameLines, (line) => line.betTypeId ?? 0);

        Object.entries(betTypeGroups).forEach(([betTypeId, typeLines]) => {
            const betTypeName = GAME_BET_TYPE_LABELS[Number(betTypeId)];
            output += `\n${betTypeName}:\n`;

            // Sort by sportsbook
            typeLines.sort((a, b) => {
                const bookA = SPORTSBOOK_NAMES[a.sportsbookId || 0] || "";
                const bookB = SPORTSBOOK_NAMES[b.sportsbookId || 0] || "";
                return bookA.localeCompare(bookB);
            });

            typeLines.forEach((line) => {
                const sportsbook = SPORTSBOOK_NAMES[line.sportsbookId || 0];
                const points = line.points ? ` ${line.points}` : "";
                const odds = line.odds
                    ? ` (${line.odds > 0 ? "+" : ""}${line.odds})`
                    : "";
                output += `  ${sportsbook}: ${line.option}${points}${odds}\n`;
            });
        });

        output += "\n";
    });

    return output;
};

/**
 * ------------------------------------------------------------
 * PROVIDER IMPLEMENTATION
 * ------------------------------------------------------------
 */

export interface ExtendedProvider extends Provider {
    name: string;
}

export const gameLinesProvider = {
    name: "gameLines",
    get: async (
        runtime: IAgentRuntime,
        message: Memory,
        state?: State
    ): Promise<string> => {
        console.log(
            "[GameLinesProvider] Received query:",
            message.content?.text
        );

        // Log memory at start of request
        console.log("[GameLinesProvider] Memory at start of request:");
        logMemoryUsage();

        try {
            // Only initialize cache if it's empty
            if (gameLinesCache.length === 0) {
                console.log("[GameLinesProvider] Initializing cache");
                gameLinesCache = await getGameLinesData();
                lastPollTime = Date.now();
            }
            // Only poll if it's been more than POLL_INTERVAL since last poll
            else if (Date.now() - lastPollTime >= POLL_INTERVAL) {
                await pollForGameLinesUpdates();
            } else {
                // Log but don't poll to avoid unnecessary memory usage
                const minutesRemaining = Math.ceil((POLL_INTERVAL - (Date.now() - lastPollTime)) / (60 * 1000));
                console.log(`[GameLinesProvider] Using cached data, next update in ${minutesRemaining} minutes`);
            }

            let lines = gameLinesCache;
            const queryText = (message.content?.text || "").toLowerCase();

            const teamQuery = extractTeamName(queryText);
            if (teamQuery) {
                console.log(
                    `[GameLinesProvider] Filtering by team: ${teamQuery}`
                );
                lines = filterGameLinesByTeam(lines, teamQuery);
            }

            const betType = extractBetType(queryText);
            if (betType !== null) {
                console.log(
                    `[GameLinesProvider] Filtering by bet type: ${GAME_BET_TYPE_LABELS[betType]}`
                );
                lines = filterGameLinesByBetType(lines, betType);
            }

            const sportsbookId = extractSportsbook(queryText);
            if (sportsbookId) {
                console.log(
                    `[GameLinesProvider] Filtering by sportsbook: ${SPORTSBOOK_NAMES[sportsbookId]}`
                );
                lines = lines.filter(
                    (line) => line.sportsbookId === sportsbookId
                );
            }

            // Log memory at end of successful request
            console.log("[GameLinesProvider] Memory at end of request:");
            logMemoryUsage();

            return formatGameLines(lines);
        } catch (error) {
            console.error(
                "[GameLinesProvider] Error in provider.get():",
                error
            );

            // Log memory on error
            console.log("[GameLinesProvider] Memory after error:");
            logMemoryUsage();

            return "Sorry, there was an error retrieving the game lines.";
        }
    },
};

// Add groupBy utility function
const groupBy = <T>(
    array: T[],
    key: (item: T) => string | number
): { [key: string]: T[] } => {
    return array.reduce(
        (result, currentItem) => {
            const groupKey = key(currentItem);
            if (!result[groupKey]) {
                result[groupKey] = [];
            }
            result[groupKey].push(currentItem);
            return result;
        },
        {} as { [key: string]: T[] }
    );
};

//NEON DB STUFF

// Add function to save cache to database
const saveGameHistoryToDb = async () => {
    try {
        const values = Object.entries(gameHistoryCache).map(
            ([eventId, data]) => ({
                event_id: String(eventId),
                event_name: String(data.eventName),
                home_team: String(data.homeTeam),
                away_team: String(data.awayTeam),
                bet_types: JSON.stringify(data.betTypes),
                updated_at: new Date().toISOString(),
            })
        );

        if (values.length === 0) {
            elizaLogger.log("No values to save to database");
            return;
        }

        await sql`
            INSERT INTO game_history ${sql(values)}
            ON CONFLICT (event_id)
            DO UPDATE SET
                bet_types = EXCLUDED.bet_types,
                updated_at = EXCLUDED.updated_at
        `;
    } catch (error) {
        elizaLogger.error("Error saving game history to database. Details:", {
            error: error instanceof Error ? error.message : "Unknown error",
            stack: error instanceof Error ? error.stack : undefined,
            values: gameHistoryCache,
        });
    }
};

// function escapeIdentifiers(str: any): string {
//     // Ensure we're working with strings
//     if (typeof str !== "string") {
//         str = String(str);
//     }
//     return str.replace(/"/g, '""');
// }

// function saveGameHistoryToJsonDb(gameHistory: any) {
//     try {
//         // Ensure data is properly stringified before saving
//         const stringifiedHistory = JSON.stringify(gameHistory);

//         return sql`
//             INSERT INTO game_history (data)
//             VALUES (${stringifiedHistory}::jsonb)
//         `;
//     } catch (error) {
//         console.error("Error saving game history:", error);
//         throw error;
//     }
// }

// Add at the top of the file, after imports
const logMemoryUsage = () => {
    const memoryUsage = process.memoryUsage();
    console.log("[GameLinesProvider] Memory usage:", {
        rss: `${Math.round(memoryUsage.rss / 1024 / 1024)} MB`,
        heapTotal: `${Math.round(memoryUsage.heapTotal / 1024 / 1024)} MB`,
        heapUsed: `${Math.round(memoryUsage.heapUsed / 1024 / 1024)} MB`,
        external: `${Math.round(memoryUsage.external / 1024 / 1024)} MB`
    });
};
