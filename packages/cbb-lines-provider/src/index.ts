import { IAgentRuntime, Memory, Provider, State } from "@elizaos/core";
import axios from "axios";
import { format, addDays } from "date-fns";
import postgres from "postgres";
import * as dotenv from "dotenv";
import { elizaLogger } from "@elizaos/core";
dotenv.config();

// Initialize database connection
const initializePostgres = () => {
    if (!process.env.DATABASE_URL) {
        elizaLogger.error("[CBBLinesProvider] DATABASE_URL environment variable is not set");
        return null;
    }

    elizaLogger.info("[CBBLinesProvider] Initializing Postgres connection...");
    return postgres(process.env.DATABASE_URL, {
        ssl: "require",
        max: 10,
        idle_timeout: 20,
        connect_timeout: 10,
        max_lifetime: 60 * 30,
    });
};

const sql = initializePostgres();

// Add clear cache function
const clearCache = () => {
    gameLinesCache = [];
    lastPollTime = 0;
    Object.keys(gameHistoryCache).forEach(key => delete gameHistoryCache[key]);
    elizaLogger.info("[CBBLinesProvider] Cache cleared");
};

// Initialize database table
const initializeDatabase = async () => {
    if (!sql) {
        elizaLogger.error("[CBBLinesProvider] Cannot initialize database - no connection");
        return;
    }

    try {
        // First verify connection
        await sql`SELECT 1`;
        elizaLogger.info("[CBBLinesProvider] Database connection verified");

        // Create table if it doesn't exist
        await sql`
            CREATE TABLE IF NOT EXISTS cbb_game_history (
                event_id TEXT PRIMARY KEY,
                event_name TEXT,
                home_team TEXT,
                away_team TEXT,
                bet_types JSONB,
                timestamp TIMESTAMP WITH TIME ZONE
            )
        `;
        elizaLogger.info("[CBBLinesProvider] Database table initialized successfully");

        // Clear cache only during initial setup
        clearCache();
        elizaLogger.info("[CBBLinesProvider] Cache cleared during initialization");

        // Verify table exists
        const tableCheck = await sql`
            SELECT EXISTS (
                SELECT FROM information_schema.tables
                WHERE table_name = 'cbb_game_history'
            )
        `;

        if (tableCheck[0]?.exists) {
            elizaLogger.info("[CBBLinesProvider] Verified cbb_game_history table exists");
        } else {
            elizaLogger.error("[CBBLinesProvider] Failed to verify table creation");
        }
    } catch (error) {
        elizaLogger.error("[CBBLinesProvider] Error initializing database:", error);
        if (error instanceof Error) {
            elizaLogger.error("[CBBLinesProvider] Error details:", error.message);
        }
    }
};

// Initialize database
initializeDatabase().catch(error => {
    elizaLogger.error("[CBBLinesProvider] Failed to initialize database:", error);
    if (error instanceof Error) {
        elizaLogger.error("[CBBLinesProvider] Error details:", error.message);
    }
});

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

const SPORTSBOOK_NAMES: { [key: number]: string } = {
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

interface EventTeam {
    id: number;
    rotationNumber: number | null;
    score: number | null;
    name: string;
}

interface MarketLines {
    [key: string]: {
        [key: string]: MarketLine;
    };
}

// Global cache and polling variables
let lastGameLinesTimestamp = "";
let gameLinesCache: GameLine[] = [];
let lastPollTime = 0;
const POLL_INTERVAL = 30 * 1000; // 30 seconds
const MOVEMENT_BASELINE_HOURS = 4; // Only keep movements from last 4 hours
const CACHE_CLEANUP_INTERVAL = 5 * 60 * 1000; // 5 minutes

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
        [GameBetType.Spread]: 1,  // Full point for spread moves
        [GameBetType.Total]: 1.5,   // Higher threshold for totals
        [GameBetType.TeamTotal]: 1.5,
    },
    prices: {
        cents: 10, // More sensitive to catch steam moves
    },
};

// Add cleanup function
const cleanupOldMovements = () => {
    const cutoffTime = new Date(Date.now() - MOVEMENT_BASELINE_HOURS * 60 * 60 * 1000);
    elizaLogger.debug(`[CBBLinesProvider] Cleaning up movements older than ${cutoffTime.toISOString()}`);

    Object.keys(gameHistoryCache).forEach(eventId => {
        const eventData = gameHistoryCache[eventId];
        Object.keys(eventData.betTypes).forEach(betTypeId => {
            const originalLength = eventData.betTypes[betTypeId].lineMovements.length;
            // Filter out old movements
            eventData.betTypes[betTypeId].lineMovements =
                eventData.betTypes[betTypeId].lineMovements.filter(move =>
                    new Date(move.timestamp) > cutoffTime
                );
            const newLength = eventData.betTypes[betTypeId].lineMovements.length;
            if (originalLength !== newLength) {
                elizaLogger.debug(`[CBBLinesProvider] Cleaned up ${originalLength - newLength} old movements for ${eventData.eventName} ${betTypeId}`);
            }
        });
    });
};

const trackGameLineMovement = (line: GameLine) => {
    if (!line.eventId || !line.betTypeId) {
        console.log("[CBBLinesProvider] Skipping line movement tracking - missing eventId or betTypeId:", line);
        return;
    }

    const eventKey = line.eventId.toString();
    if (!gameHistoryCache[eventKey]) {
        console.log("[CBBLinesProvider] Creating new event in history cache:", {
            eventId: eventKey,
            eventName: line.eventName,
            homeTeam: line.homeTeam,
            awayTeam: line.awayTeam
        });

        gameHistoryCache[eventKey] = {
            eventName: line.eventName ?? "Unknown Game",
            homeTeam: line.homeTeam || "",
            awayTeam: line.awayTeam || "",
            betTypes: {},
        };
    }

    // For spreads, we need to track each side separately
    const betTypeKey = line.betTypeId === GameBetType.Spread
        ? `${line.betTypeId}_${line.side}`
        : line.betTypeId;

    if (!gameHistoryCache[eventKey].betTypes[betTypeKey]) {
        console.log("[CBBLinesProvider] Creating new bet type for event:", {
            eventId: eventKey,
            betType: GAME_BET_TYPE_LABELS[line.betTypeId],
            side: line.side
        });

        gameHistoryCache[eventKey].betTypes[betTypeKey] = {
            lineMovements: [],
        };
    }

    const movements = gameHistoryCache[eventKey].betTypes[betTypeKey].lineMovements;

    // Create new movement with our own timestamp
    const newMovement = {
        points: line.points || 0,
        odds: line.odds || 0,
        timestamp: new Date().toISOString(), // Use our polling time instead of line.modifiedOn
        sportsbookId: line.sportsbookId || 0,
    };

    // Check if this exact movement already exists
    const movementExists = movements.some(m =>
        m.points === newMovement.points &&
        m.odds === newMovement.odds &&
        m.sportsbookId === newMovement.sportsbookId
    );

    if (!movementExists) {
        console.log("[CBBLinesProvider] Adding new line movement:", {
            eventId: eventKey,
            eventName: line.eventName,
            betType: GAME_BET_TYPE_LABELS[line.betTypeId],
            side: line.side,
            movement: {
                ...newMovement,
                sportsbook: SPORTSBOOK_NAMES[line.sportsbookId || 0] || 'Unknown'
            },
            totalMovements: movements.length + 1
        });

        movements.push(newMovement);

        // Sort movements by timestamp
        movements.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

        // Log current state after update
        console.log("[CBBLinesProvider] Current movements for event:", {
            eventId: eventKey,
            eventName: line.eventName,
            betType: GAME_BET_TYPE_LABELS[line.betTypeId],
            side: line.side,
            movements: movements.map(m => ({
                points: m.points,
                odds: m.odds,
                timestamp: m.timestamp,
                sportsbook: SPORTSBOOK_NAMES[m.sportsbookId] || 'Unknown'
            }))
        });
    }
};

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
                    `[CBBLinesProvider] Unknown odds format: ${sourceFormat}`
                );
                return null;
        }
    } catch (error) {
        console.error(
            `[CBBLinesProvider] Error converting odds: ${odds} (format: ${sourceFormat})`,
            error
        );
        return null;
    }
};

// Add CBB team mappings
const CBB_TEAM_IDS: { [key: number]: string } = {
    // This will be populated from the list you provided
    // For now, let's add a few examples
    1: "DUKE",
    2: "UNC",
    3: "UK",
    4: "KU",
    // ... we'll add more
};

const CBB_TEAM_NAMES: { [key: string]: string[] } = {
    "DUKE": ["duke", "blue devils"],
    "UNC": ["unc", "north carolina", "tar heels"],
    "KENTUCKY": ["kentucky", "wildcats", "uk"],
    "KANSAS": ["kansas", "jayhawks", "ku"],
    "UCLA": ["ucla", "bruins"],
    "INDIANA": ["indiana", "hoosiers", "iu"],
    "MICHIGAN": ["michigan", "wolverines"],
    "MICHIGAN_ST": ["michigan state", "michigan st", "spartans", "msu"],
    "VILLANOVA": ["villanova", "wildcats", "nova"],
    "GONZAGA": ["gonzaga", "bulldogs", "zags"],
    "ARIZONA": ["arizona", "wildcats"],
    "PURDUE": ["purdue", "boilermakers"],
    "BAYLOR": ["baylor", "bears"],
    "TEXAS": ["texas", "longhorns"],
    "HOUSTON": ["houston", "cougars"],
    "TENNESSEE": ["tennessee", "volunteers", "vols"],
    "AUBURN": ["auburn", "tigers"],
    "ARKANSAS": ["arkansas", "razorbacks"],
    "VIRGINIA": ["virginia", "cavaliers", "uva"],
    "WISCONSIN": ["wisconsin", "badgers"],
    "ILLINOIS": ["illinois", "fighting illini"],
    "IOWA": ["iowa", "hawkeyes"],
    "OHIO_ST": ["ohio state", "ohio st", "buckeyes", "osu"],
    "SYRACUSE": ["syracuse", "orange"],
    "LOUISVILLE": ["louisville", "cardinals"],
    "FLORIDA": ["florida", "gators"],
    "LSU": ["lsu", "louisiana state", "tigers"],
    "ALABAMA": ["alabama", "crimson tide"],
    "OKLAHOMA": ["oklahoma", "sooners", "ou"],
    "OKLAHOMA_ST": ["oklahoma state", "oklahoma st", "cowboys", "osu"],
    "OREGON": ["oregon", "ducks"],
    "USC": ["usc", "southern california", "trojans"],
    "FLORIDA_ST": ["florida state", "florida st", "seminoles", "fsu"],
    "MIAMI_FL": ["miami", "hurricanes"],
    "NOTRE_DAME": ["notre dame", "fighting irish"],
    "PROVIDENCE": ["providence", "friars"],
    "CREIGHTON": ["creighton", "bluejays"],
    "XAVIER": ["xavier", "musketeers"],
    "MARQUETTE": ["marquette", "golden eagles"],
    "SETON_HALL": ["seton hall", "pirates"],
    "BUTLER": ["butler", "bulldogs"],
    "GEORGETOWN": ["georgetown", "hoyas"],
    "ST_JOHNS": ["st johns", "saint johns", "red storm"],
    "DEPAUL": ["depaul", "blue demons"],
    "WEST_VIRGINIA": ["west virginia", "mountaineers", "wvu"],
    "TEXAS_TECH": ["texas tech", "red raiders"],
    "TCU": ["tcu", "texas christian", "horned frogs"],
    "KANSAS_ST": ["kansas state", "kansas st", "wildcats", "ksu"],
    "IOWA_ST": ["iowa state", "iowa st", "cyclones", "isu"],
    "OREGON_ST": ["oregon state", "oregon st", "beavers", "osu"],
    "WASHINGTON": ["washington", "huskies", "uw"],
    "WASHINGTON_ST": ["washington state", "washington st", "cougars", "wsu"],
    "ARIZONA_ST": ["arizona state", "arizona st", "sun devils", "asu"],
    "COLORADO": ["colorado", "buffaloes", "buffs"],
    "UTAH": ["utah", "utes"],
    "STANFORD": ["stanford", "cardinal"],
    "CAL": ["cal", "california", "golden bears"],
    "MARYLAND": ["maryland", "terrapins", "terps"],
    "RUTGERS": ["rutgers", "scarlet knights"],
    "PENN_ST": ["penn state", "penn st", "nittany lions", "psu"],
    "MINNESOTA": ["minnesota", "golden gophers"],
    "NEBRASKA": ["nebraska", "cornhuskers"],
    "NORTHWESTERN": ["northwestern", "wildcats"],
    "CLEMSON": ["clemson", "tigers"],
    "NC_STATE": ["nc state", "north carolina state", "wolfpack"],
    "WAKE_FOREST": ["wake forest", "demon deacons"],
    "GEORGIA_TECH": ["georgia tech", "yellow jackets"],
    "BOSTON_COLLEGE": ["boston college", "eagles", "bc"],
    "PITT": ["pitt", "pittsburgh", "panthers"],
    "VIRGINIA_TECH": ["virginia tech", "hokies", "vt"],
    "SOUTH_CAROLINA": ["south carolina", "gamecocks"],
    "MISSISSIPPI": ["ole miss", "mississippi", "rebels"],
    "MISSISSIPPI_ST": ["mississippi state", "mississippi st", "bulldogs", "msu"],
    "VANDERBILT": ["vanderbilt", "commodores", "vandy"],
    "GEORGIA": ["georgia", "bulldogs", "uga"],
    "MISSOURI": ["missouri", "tigers", "mizzou"],
};

// Add robust date handling functions
const getEstDate = (): Date => {
    const now = new Date();
    return new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
};

const getEstDateString = (): string => {
    return format(getEstDate(), "yyyy-MM-dd");
};

const getEstDateFromUtc = (utcDateStr: string): string => {
    const utcDate = new Date(utcDateStr);
    const estDate = new Date(utcDate.toLocaleString("en-US", { timeZone: "America/New_York" }));
    // If it's before 6 AM EST, consider it part of the previous day
    if (estDate.getHours() < 6) {
        estDate.setDate(estDate.getDate() - 1);
    }
    return format(estDate, "yyyy-MM-dd");
};

const isGameToday = (eventStart: string): boolean => {
    const todayEst = getEstDateString();
    const eventDateEst = getEstDateFromUtc(eventStart);
    return eventDateEst === todayEst;
};

// Synchronous function to check if we need to poll
const shouldPollForUpdates = (): boolean => {
    return Date.now() - lastPollTime >= POLL_INTERVAL;
};

const pollForGameLinesUpdates = async (): Promise<void> => {
    if (shouldPollForUpdates()) {
        console.log("[CBBLinesProvider] Polling for updates...");
        gameLinesCache = await getGameLinesData();
        lastPollTime = Date.now();
        console.log(
            `[CBBLinesProvider] Cache updated with ${gameLinesCache.length} lines`
        );
    }
};

// Update the getGameLinesData function
const getGameLinesData = async (): Promise<GameLine[]> => {
    try {
        console.log("[CBBLinesProvider] Fetching game lines from Unabated API...");
        const response = await axios.get(
            "https://partner-api.unabated.com/api/markets/gameOdds",
            {
                headers: {
                    "x-api-key": process.env.UNABATED_API_KEY || "",
                },
            }
        );

        const data = response.data;
        const cbbKey = "lg4:pt1:pregame"; // College Basketball key
        const cbbEvents = data.gameOddsEvents?.[cbbKey] || [];
        const gameLines: GameLine[] = [];

        console.log(`[CBBLinesProvider] Found ${cbbEvents.length} CBB events`);

        const now = getEstDate();

        for (const event of cbbEvents) {
            // Skip if not today's game
            if (!isGameToday(event.eventStart)) {
                continue;
            }

            // Convert event time to EST for start time comparison
            const eventDate = new Date(event.eventStart);
            const estEventDate = new Date(eventDate.toLocaleString("en-US", { timeZone: "America/New_York" }));

            // Skip if game has already started
            if (estEventDate <= now) {
                console.log(`[CBBLinesProvider] Skipping started game: ${event.eventName} (started at ${estEventDate.toLocaleTimeString()})`);
                continue;
            }

            const eventTeams = event.eventTeams || {};
            const homeTeamData = eventTeams["1"];
            const awayTeamData = eventTeams["0"];

            // Get team names from the teams section of the response
            const homeTeamName = data.teams?.[homeTeamData?.id]?.name;
            const awayTeamName = data.teams?.[awayTeamData?.id]?.name;

            if (!homeTeamName || !awayTeamName) {
                console.log(`[CBBLinesProvider] Missing team names for event ${event.eventId}:`, {
                    homeTeam: homeTeamData,
                    awayTeam: awayTeamData
                });
                continue;
            }

            // Process each market line
            Object.entries(event.gameOddsMarketSourcesLines || {}).forEach(
                ([marketKey, marketValue]) => {
                    // Skip if the market key doesn't match our expected format
                    if (!marketKey.includes(":ms")) {
                        return;
                    }

                    const [sideInfo, marketSourceInfo] = marketKey.split(":");
                    const sideIndex = parseInt(sideInfo.replace("si", ""));
                    const marketSourceId = parseInt(
                        marketSourceInfo.replace("ms", "").split(":")[0]
                    );

                    // Skip if we couldn't parse the market source ID
                    if (isNaN(marketSourceId)) {
                        return;
                    }

                    // Process each bet type
                    Object.entries(marketValue || {}).forEach(([betKey, line]) => {
                        const betTypeId = parseInt(betKey.replace("bt", ""));

                        // Only process specified bet types
                        if (![1, 2, 3, 4].includes(betTypeId)) return;

                        // Skip invalid or live lines
                        if (!line || line.statusId === StatusId.Live) {
                            return;
                        }

                        // Get the appropriate label for this bet type and side
                        const optionLabel = getBetOptionLabel(betTypeId, sideIndex, homeTeamName, awayTeamName);

                        const side = sideIndex === SideIndex.HomeOrUnder ? "home/under" : "away/over";
                        let points = line.points;

                        // For spreads, adjust the points based on side
                        if (betTypeId === GameBetType.Spread && points !== null && points !== undefined) {
                            points = side === "home/under" ? -Math.abs(points) : Math.abs(points);
                        }

                        const gameLine: GameLine = {
                            eventId: event.eventId,
                            eventStart: event.eventStart,
                            eventName: `${awayTeamName} @ ${homeTeamName}`,
                            homeTeam: homeTeamName,
                            awayTeam: awayTeamName,
                            sportsbookId: marketSourceId,
                            betTypeId,
                            points,
                            odds: line.americanPrice,
                            modifiedOn: line.modifiedOn,
                            option: optionLabel,
                            side,
                        };

                        // Track movement for analysis
                        trackGameLineMovement(gameLine);

                        gameLines.push(gameLine);
                    });
                }
            );
        }

        console.log(`[CBBLinesProvider] Processed ${gameLines.length} game lines`);

        // Update cache
        gameLinesCache = gameLines;
        lastPollTime = Date.now();

        // Try to save to database but don't let it block or crash
        try {
            await saveGameHistoryToDb();
        } catch (error) {
            elizaLogger.error("[CBBLinesProvider] Database save failed but continuing:", error);
        }

        return gameLines;
    } catch (error) {
        console.error("[CBBLinesProvider] Error fetching game lines:", error);
        if (axios.isAxiosError(error)) {
            console.error("[CBBLinesProvider] API Error:", {
                status: error.response?.status,
                data: error.response?.data,
            });
        }
        return [];
    }
};

// Helper function to get bet option label
const getBetOptionLabel = (betTypeId: number, sideIndex: number, homeTeam: string, awayTeam: string): string => {
    switch (betTypeId) {
        case GameBetType.Moneyline:
            return sideIndex === SideIndex.HomeOrUnder ? homeTeam : awayTeam;
        case GameBetType.Spread:
            return sideIndex === SideIndex.HomeOrUnder ? homeTeam : awayTeam;
        case GameBetType.Total:
            return sideIndex === SideIndex.HomeOrUnder ? "Under" : "Over";
        case GameBetType.TeamTotal:
            return `${sideIndex === SideIndex.HomeOrUnder ? homeTeam : awayTeam} Team Total`;
        default:
            return "";
    }
};

// Update saveGameHistoryToDb to handle missing database connection
const saveGameHistoryToDb = async () => {
    if (!sql) {
        elizaLogger.error("[CBBLinesProvider] Cannot save to database - no connection");
        return;
    }

    try {
        const timestamp = new Date().toISOString();
        const historyData = Object.entries(gameHistoryCache).map(
            ([eventId, data]) => ({
                event_id: eventId,
                event_name: data.eventName,
                home_team: data.homeTeam,
                away_team: data.awayTeam,
                bet_types: data.betTypes,
                timestamp,
            })
        );

        if (historyData.length === 0) {
            elizaLogger.info("[CBBLinesProvider] No game history to save");
            return;
        }

        await sql`
            INSERT INTO cbb_game_history ${sql(historyData)}
            ON CONFLICT (event_id) DO UPDATE SET
            bet_types = EXCLUDED.bet_types,
            timestamp = EXCLUDED.timestamp
        `;

        elizaLogger.info(
            `[CBBLinesProvider] Saved ${historyData.length} game histories to database`
        );
    } catch (error) {
        elizaLogger.error("[CBBLinesProvider] Error saving game history:", error);
        if (error instanceof Error) {
            elizaLogger.error("[CBBLinesProvider] Error details:", error.message);
        }
    }
};

const filterGameLinesByTeam = (
    lines: GameLine[],
    teamQuery: string
): GameLine[] => {
    const normalizedQuery = teamQuery.toLowerCase();
    return lines.filter((line) => {
        if (!line.eventName) return false;
        return (
            line.homeTeam?.toLowerCase().includes(normalizedQuery) ||
            line.awayTeam?.toLowerCase().includes(normalizedQuery)
        );
    });
};

const filterGameLinesByBetType = (
    lines: GameLine[],
    betType: GameBetType
): GameLine[] => {
    return lines.filter((line) => {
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
                let points = "";
                let odds = "";

                if (line.betTypeId === GameBetType.Spread) {
                    // Points are already adjusted in getGameLinesData, just format them
                    const pointValue = line.points || 0;
                    points = ` ${pointValue > 0 ? "+" : ""}${pointValue}`;
                } else if (line.points) {
                    points = ` ${line.points}`;
                }

                if (line.odds) {
                    odds = ` (${line.odds > 0 ? "+" : ""}${line.odds})`;
                }

                // For spreads, don't show the team name since it's in the game name
                const displayText = line.betTypeId === GameBetType.Spread ? "" : `${line.option} `;
                output += `  ${sportsbook}: ${displayText}${points}${odds}\n`;
            });
        });

        output += "\n";
    });

    return output;
};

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

export interface ExtendedProvider extends Provider {
    name: string;
}

/**
 * ------------------------------------------------------------
 * QUERY PROCESSING
 * ------------------------------------------------------------
 */

const extractTeamName = (message: string): string | null => {
    const messageWords = message.toLowerCase().split(/\s+/);

    // Try to match team names from the API response
    const lines = gameLinesCache || [];
    const teamNames = new Set<string>();

    // Build set of available team names from current games
    lines.forEach(line => {
        if (line.homeTeam) teamNames.add(line.homeTeam.toLowerCase());
        if (line.awayTeam) teamNames.add(line.awayTeam.toLowerCase());
    });

    // First try exact word matches
    for (const word of messageWords) {
        for (const teamName of teamNames) {
            if (teamName.toLowerCase() === word) {
                return teamName;
            }
        }
    }

    // Then try partial matches
    for (const teamName of teamNames) {
        if (message.toLowerCase().includes(teamName.toLowerCase())) {
            return teamName;
        }
    }

    return null;
};

const extractBetType = (message: string): GameBetType | null => {
    const lower = message.toLowerCase();
    const words = lower.split(/\s+/);

    // Check for team total first (most specific)
    if (lower.includes("team total") || lower.includes("team over") || lower.includes("team under")) {
        return GameBetType.TeamTotal;
    }

    // Check for moneyline variations
    if (words.some(word =>
        word === "ml" ||
        word === "moneyline" ||
        word === "money-line" ||
        word === "money line" ||
        (word === "money" && lower.includes("line"))
    )) {
        return GameBetType.Moneyline;
    }

    // Check for total variations
    if (words.some(word =>
        word === "total" ||
        word === "over" ||
        word === "under" ||
        word === "o/u" ||
        word === "ou" ||
        word === "over/under"
    ) || lower.includes("over/under")) {
        return GameBetType.Total;
    }

    // Check for spread variations - look for explicit spread indicators
    if (words.some(word =>
        word === "spread" ||
        word === "-" ||
        word === "+" ||
        word.startsWith("+") ||
        word.startsWith("-") ||
        (word === "line" && !lower.includes("money")) ||
        word === "points" ||
        word.match(/^[+-]?\d+\.?\d*$/)
    )) {
        return GameBetType.Spread;
    }

    // If no specific bet type is found but there's a point value, check context
    if (lower.match(/[+-]?\d+\.?\d*/)) {
        // If context suggests totals, use that
        if (lower.includes("points") || lower.includes("score")) {
            return GameBetType.Total;
        }
        // Default to spread only if no other context
        return GameBetType.Spread;
    }

    return null;
};

const extractSportsbook = (message: string): number | undefined => {
    const lower = message.toLowerCase();
    const words = lower.split(/\s+/);

    // Common variations mapping
    const variations: { [key: string]: number } = {
        // DraftKings variations
        "draftkings": 1,
        "dk": 1,
        "draft kings": 1,

        // FanDuel variations
        "fanduel": 2,
        "fd": 2,
        "fan duel": 2,

        // BetMGM variations
        "betmgm": 4,
        "mgm": 4,
        "bet mgm": 4,

        // Circa variations
        "circa": 6,

        // Pinnacle variations
        "pinnacle": 7,
        "pinny": 7,

        // Bookmaker variations
        "bookmaker": 8,
        "bm": 8,

        // BetOnline variations
        "betonline": 9,
        "bol": 9,
        "bet online": 9,

        // Bovada variations
        "bovada": 10,

        // BetRivers variations
        "betrivers": 17,
        "rivers": 17,
        "bet rivers": 17,

        // Caesars variations
        "caesars": 20,
        "czr": 20,
        "caesar": 20,
    };

    // Try exact word matches first
    for (const word of words) {
        if (variations[word]) {
            return variations[word];
        }
    }

    // Then try substring matches
    for (const [variation, id] of Object.entries(variations)) {
        if (lower.includes(variation)) {
            return id;
        }
    }

    return undefined;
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
        team: string;
    };
    priceMovement?: {
        movement: number;
        oldPrice: number;
        newPrice: number;
        sportsbook: string;
    };
}[] => {
    const cutoffTime = new Date(Date.now() - minutes * 60 * 1000);
    const lineThreshold = 0.5; // Lower threshold to catch more movements
    const priceThreshold = 5; // Lower threshold for price changes

    // Get all events with their lines
    const movers = Object.entries(gameHistoryCache)
        .map(([_, history]) => {
            if (!history.betTypes[betType]?.lineMovements) return null;

            const movements = history.betTypes[betType].lineMovements
                .filter(m => new Date(m.timestamp) > cutoffTime)
                .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

            if (movements.length < 2) return null;

            // Get first and last movement for comparison
            const oldestMove = movements[0];
            const newestMove = movements[movements.length - 1];

            const lineMovement = newestMove.points - oldestMove.points;
            const priceMovement = Math.abs(newestMove.odds - oldestMove.odds);

            // Only include if movement exceeds thresholds
            if (Math.abs(lineMovement) < lineThreshold && priceMovement < priceThreshold) return null;

            return {
                eventName: history.eventName,
                ...(Math.abs(lineMovement) >= lineThreshold && {
                    lineMovement: {
                        movement: lineMovement,
                        oldLine: oldestMove.points,
                        newLine: newestMove.points,
                        team: history.homeTeam // Add team context
                    },
                }),
                ...(priceMovement >= priceThreshold && {
                    priceMovement: {
                        movement: priceMovement,
                        oldPrice: oldestMove.odds,
                        newPrice: newestMove.odds,
                        sportsbook: SPORTSBOOK_NAMES[newestMove.sportsbookId] || "Unknown"
                    },
                })
            };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => {
            const aMax = Math.max(
                a.lineMovement ? Math.abs(a.lineMovement.movement) : 0,
                a.priceMovement ? a.priceMovement.movement / 10 : 0
            );
            const bMax = Math.max(
                b.lineMovement ? Math.abs(b.lineMovement.movement) : 0,
                b.priceMovement ? b.priceMovement.movement / 10 : 0
            );
            return bMax - aMax;
        })
        .slice(0, limit);

    // Log the movements we found for debugging
    console.log("[CBBLinesProvider] Found movers:", JSON.stringify(movers, null, 2));

    return movers;
};

// Add function to find best price for a team
const findBestPrice = (
    lines: GameLine[],
    teamName: string,
    betType: GameBetType = GameBetType.Spread
): {
    bestPrice: {
        sportsbook: string;
        points: number;
        odds: number;
    };
    allPrices: {
        sportsbook: string;
        points: number;
        odds: number;
    }[];
} | null => {
    const teamLines = lines.filter(
        (line) =>
            line.betTypeId === betType &&
            (line.homeTeam?.toLowerCase().includes(teamName.toLowerCase()) ||
             line.awayTeam?.toLowerCase().includes(teamName.toLowerCase()))
    );

    if (teamLines.length === 0) return null;

    const prices = teamLines.map(line => ({
        sportsbook: SPORTSBOOK_NAMES[line.sportsbookId || 0] || "Unknown",
        points: line.points || 0,
        odds: line.odds || 0
    }));

    // Sort by points and odds to find the best price
    prices.sort((a, b) => {
        if (a.points !== b.points) {
            return b.points - a.points; // Higher points is better for the bettor
        }
        return b.odds - a.odds; // Higher odds is better
    });

    return {
        bestPrice: prices[0],
        allPrices: prices
    };
};

// Update the provider's get function to handle these new query types
export const cbbLinesProvider = {
    name: "cbbLines",
    get: async (
        runtime: IAgentRuntime,
        message: Memory,
        state?: State
    ): Promise<string> => {
        const queryText = message.content?.text || "";
        const isAutomatedCheck = message.content?.source === "evaluator";

        console.log("[CBBLinesProvider] Received query:", isAutomatedCheck ? "AUTOMATED_CHECK" : queryText);

        try {
            // Initialize cache if empty
            if (gameLinesCache.length === 0) {
                console.log("[CBBLinesProvider] Cache is empty, initializing...");
                gameLinesCache = await getGameLinesData();
                lastPollTime = Date.now();
            } else if (shouldPollForUpdates()) {
                // Only poll if interval has passed
                await pollForGameLinesUpdates();
            }

            // For automated checks, return raw line movements
            if (isAutomatedCheck) {
                elizaLogger.info("[CBBLinesProvider] Checking cache for Duke/Virginia game");
                Object.entries(gameHistoryCache).forEach(([eventId, data]) => {
                    if (data.eventName.includes("Duke") || data.eventName.includes("Virginia")) {
                        elizaLogger.info(`[CBBLinesProvider] Found game: ${data.eventName}`);
                        Object.entries(data.betTypes).forEach(([betTypeId, typeData]) => {
                            elizaLogger.info(`[CBBLinesProvider] Bet type ${GAME_BET_TYPE_LABELS[Number(betTypeId)]}:`);
                            typeData.lineMovements.forEach(move => {
                                elizaLogger.info(`[CBBLinesProvider] - ${new Date(move.timestamp).toLocaleTimeString()}: ${move.points} (${move.odds}) from ${SPORTSBOOK_NAMES[move.sportsbookId]}`);
                            });
                        });
                    }
                });

                const movements = Object.entries(gameHistoryCache)
                    .map(([eventId, data]) => {
                        const betTypes = Object.entries(data.betTypes)
                            .map(([betTypeId, typeData]) => {
                                const movements = typeData.lineMovements;
                                if (movements.length < 2) return null;

                                const oldestMove = movements[0];
                                const newestMove = movements[movements.length - 1];
                                return `${data.eventName} - ${GAME_BET_TYPE_LABELS[Number(betTypeId)]}:
- ${SPORTSBOOK_NAMES[oldestMove.sportsbookId]}: ${oldestMove.points} (${oldestMove.odds}) → ${newestMove.points} (${newestMove.odds})`;
                            })
                            .filter(Boolean);
                        return betTypes.join('\n');
                    })
                    .filter(Boolean)
                    .join('\n\n');

                return movements || "No movements tracked";
            }

            // For user queries, use cached data
            let lines = gameLinesCache;
            console.log(`[CBBLinesProvider] Using cached data with ${lines.length} total lines`);

            // Check if query is about line movements
            if (queryText.toLowerCase().includes("moved") ||
                queryText.toLowerCase().includes("movement")) {
                const movers = getBiggestMovers(GameBetType.Spread, 60);
                if (movers.length === 0) return "No significant line movements in the last hour.";

                let output = "Biggest spread movements in the last hour:\n\n";
                movers.forEach((move) => {
                    output += `${move.eventName}\n`;
                    if (move.lineMovement) {
                        output += `  Line moved: ${move.lineMovement.oldLine} → ${move.lineMovement.newLine} (${move.lineMovement.movement > 0 ? "+" : ""}${move.lineMovement.movement})\n`;
                    }
                    if (move.priceMovement) {
                        output += `  ${move.priceMovement.sportsbook} odds: ${move.priceMovement.oldPrice} → ${move.priceMovement.newPrice}\n`;
                    }
                    output += "\n";
                });
                return output;
            }

            // Check if query is about best price
            if (queryText.toLowerCase().includes("best price") ||
                queryText.toLowerCase().includes("best line") ||
                queryText.toLowerCase().includes("where's the best")) {
                const teamQuery = extractTeamName(queryText);
                if (!teamQuery) return "Could not identify team in query.";

                const bestPrices = findBestPrice(lines, teamQuery);
                if (!bestPrices) return `No lines found for ${teamQuery}.`;

                let output = `Prices for ${teamQuery}:\n\n`;
                output += `Best price: ${bestPrices.bestPrice.sportsbook} ${bestPrices.bestPrice.points > 0 ? "+" : ""}${bestPrices.bestPrice.points} (${bestPrices.bestPrice.odds > 0 ? "+" : ""}${bestPrices.bestPrice.odds})\n\n`;
                output += "All prices:\n";
                bestPrices.allPrices.forEach(price => {
                    output += `${price.sportsbook}: ${price.points > 0 ? "+" : ""}${price.points} (${price.odds > 0 ? "+" : ""}${price.odds})\n`;
                });
                return output;
            }

            // Original filtering logic for standard queries
            const teamQuery = extractTeamName(queryText);
            if (teamQuery) {
                console.log(`[CBBLinesProvider] Filtering by team: ${teamQuery}`);
                lines = filterGameLinesByTeam(lines, teamQuery);
                console.log(`[CBBLinesProvider] Found ${lines.length} lines for team ${teamQuery}`);
            }

            const betType = extractBetType(queryText);
            if (betType !== null) {
                console.log(`[CBBLinesProvider] Filtering by bet type: ${GAME_BET_TYPE_LABELS[betType]}`);
                lines = filterGameLinesByBetType(lines, betType);
                console.log(`[CBBLinesProvider] Found ${lines.length} lines for bet type ${GAME_BET_TYPE_LABELS[betType]}`);
            }

            const sportsbookId = extractSportsbook(queryText);
            if (sportsbookId) {
                console.log(`[CBBLinesProvider] Filtering by sportsbook: ${SPORTSBOOK_NAMES[sportsbookId]}`);
                lines = lines.filter((line) => line.sportsbookId === sportsbookId);
            }

            return formatGameLines(lines);
        } catch (error) {
            console.error("[CBBLinesProvider] Error in provider.get():", error);
            return "Sorry, there was an error retrieving the CBB lines.";
        }
    },
};

// Start cleanup interval when provider initializes
setInterval(cleanupOldMovements, CACHE_CLEANUP_INTERVAL);