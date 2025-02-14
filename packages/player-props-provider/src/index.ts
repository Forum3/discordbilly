import { IAgentRuntime, Memory, Provider, State } from "@elizaos/core";
import axios from "axios";
import { format } from "date-fns";
import postgres from "postgres";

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

interface BetData {
    betTypeId?: number;
    marketSourceId?: number;
    points?: number;
    sourcePrice?: number;
    modifiedOn?: string;
    sourceFormat?: number;
    americanPrice?: number;
}

interface MarketLine {
    [betKey: string]: BetData;
}

interface Event {
    eventId?: number;
    eventStart?: string;
    eventName?: string;
    personId?: number;
    propsMarketSourcesLines?: { [key: string]: MarketLine };
    propsMarketSourceLines?: { [key: string]: MarketLine };
}

interface Person {
    firstName?: string;
    lastName?: string;
    fullName?: string;
}

// Define prop types and their corresponding bet types
enum PropType {
    Points = "points",
    Rebounds = "rebounds",
    Assists = "assists",
}

const PROP_TYPE_TO_BET_TYPE: { [key in PropType]: number } = {
    [PropType.Points]: 73,
    [PropType.Rebounds]: 77,
    [PropType.Assists]: 70,
};

const BET_TYPE_TO_PROP_TYPE: { [key: number]: PropType } = {
    73: PropType.Points,
    77: PropType.Rebounds,
    70: PropType.Assists,
};

export interface PropLine {
    eventId?: number;
    eventStart?: string;
    playerName: string;
    sportsbookId?: number;
    option: string;
    points?: number;
    odds?: number;
    sourceFormat?: number;
    americanPrice?: number;
    modifiedOn?: string;
    eventName?: string;
    homeTeam?: string;
    awayTeam?: string;
    propType: PropType; // Add prop type
    betTypeId?: number; // Add bet type ID
}

type EventsByLeague = {
    [key: string]: Event[];
};

// Add interfaces for tracking line history
interface LineMovement {
    points: number;
    odds: number;
    timestamp: string;
    sportsbookId: number;
    option: string;
    propType: PropType; // Add prop type
}

interface PropTypeHistory {
    lineMovements: LineMovement[];
    currentLines: {
        [sportsbookId: number]: {
            points: number;
            overOdds: number;
            underOdds: number;
            lastUpdated: string;
        };
    };
}

interface PlayerPropHistory {
    playerName: string;
    eventId: number;
    eventStart: string;
    propTypes: {
        [key in PropType]: PropTypeHistory;
    };
}

interface CacheData {
    lastTimestamp: string;
    propHistory: { [key: string]: PlayerPropHistory };
    lastUpdate: string;
    cacheDate: string;
}

const toAmericanOdds = (
    odds: number | undefined,
    sourceFormat: number | undefined,
    americanPrice: number | undefined
): number | null => {
    if (americanPrice !== undefined) {
        // If americanPrice is provided directly, use it
        return americanPrice;
    }

    if (!odds) return null;

    try {
        switch (sourceFormat) {
            case 1: // Already American odds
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
            case 5: // Sporttrade (0 to 100)
                const sportTradeToDecimal = 100 / odds;
                return toAmericanOdds(sportTradeToDecimal, 2, undefined);
            default:
                console.error(
                    `[PlayerPropsProvider] Unknown odds format: ${sourceFormat}`
                );
                return null;
        }
    } catch (error) {
        console.error(
            `[PlayerPropsProvider] Error converting odds: ${odds} (format: ${sourceFormat})`,
            error
        );
        return null;
    }
};

const parseEventDatetime = (dateStr: string): Date => {
    return new Date(dateStr);
};

// Add helper functions for EST/EDT date handling
const getEstDate = (): Date => {
    const now = new Date();
    const estDate = new Date(
        now.toLocaleString("en-US", { timeZone: "America/New_York" })
    );
    console.log(
        `[PlayerPropsProvider] Current EST date/time: ${format(estDate, "yyyy-MM-dd HH:mm:ss")}`
    );
    return estDate;
};

const getEstDateString = (): string => {
    return format(getEstDate(), "yyyy-MM-dd");
};

const getEstDateFromUtc = (utcDateStr: string): string => {
    console.log(
        `[PlayerPropsProvider] Converting UTC date: ${utcDateStr} to EST`
    );
    const utcDate = new Date(utcDateStr);
    // Convert to EST/EDT
    const estDate = new Date(
        utcDate.toLocaleString("en-US", { timeZone: "America/New_York" })
    );
    console.log(
        `[PlayerPropsProvider] EST date before adjustment: ${format(estDate, "yyyy-MM-dd HH:mm:ss")}`
    );

    // If it's between midnight and 6 AM EST, consider it part of the previous day
    if (estDate.getHours() < 6) {
        estDate.setDate(estDate.getDate() - 1);
        console.log(
            `[PlayerPropsProvider] Adjusted to previous day due to early hours: ${format(estDate, "yyyy-MM-dd HH:mm:ss")}`
        );
    }

    const result = format(estDate, "yyyy-MM-dd");
    console.log(`[PlayerPropsProvider] Final EST date: ${result}`);
    return result;
};

// Add new interface for team info
interface TeamInfo {
    homeTeam: string;
    awayTeam: string;
}

// Add helper function to parse event name
const parseEventName = (eventName?: string): TeamInfo | null => {
    if (!eventName) return null;

    // Clean up the event name first
    const cleanedName = eventName.replace(/\s+/g, " ").trim();
    console.log(`[PlayerPropsProvider] Parsing event name: ${cleanedName}`);

    // Handle various event name formats
    const parts = cleanedName
        .split(/\s*(?:@|vs\.?|versus)\s*/i)
        .map((part) => part.trim());
    if (parts.length !== 2) {
        console.log(
            `[PlayerPropsProvider] Could not split event name into two parts: ${cleanedName}`
        );
        return null;
    }

    // Extract team names with city
    const [awayTeam, homeTeam] = parts;
    console.log(
        `[PlayerPropsProvider] Extracted teams - Away: ${awayTeam}, Home: ${homeTeam}`
    );

    return {
        awayTeam: normalizeTeamName(awayTeam),
        homeTeam: normalizeTeamName(homeTeam),
    };
};

// Add helper function to normalize team names
const normalizeTeamName = (name: string): string => {
    const teamAliases: { [key: string]: string[] } = {
        ATL: ["atlanta", "hawks", "atlanta hawks", "hawks atlanta", "atl"],
        BOS: ["boston", "celtics", "boston celtics", "celtics boston", "bos"],
        BKN: ["brooklyn", "nets", "brooklyn nets", "nets brooklyn", "bkn"],
        CHA: [
            "charlotte",
            "hornets",
            "charlotte hornets",
            "hornets charlotte",
            "cha",
        ],
        CHI: ["chicago", "bulls", "chicago bulls", "bulls chicago", "chi"],
        CLE: [
            "cleveland",
            "cavaliers",
            "cavs",
            "cleveland cavaliers",
            "cavaliers cleveland",
            "cle",
        ],
        DAL: [
            "dallas",
            "mavericks",
            "mavs",
            "dallas mavericks",
            "mavericks dallas",
            "dal",
        ],
        DEN: ["denver", "nuggets", "denver nuggets", "nuggets denver", "den"],
        DET: [
            "detroit",
            "pistons",
            "detroit pistons",
            "pistons detroit",
            "det",
        ],
        GSW: [
            "golden state",
            "warriors",
            "golden state warriors",
            "warriors golden state",
            "gs warriors",
            "gsw",
        ],
        HOU: [
            "houston",
            "rockets",
            "houston rockets",
            "rockets houston",
            "hou",
        ],
        IND: ["indiana", "pacers", "indiana pacers", "pacers indiana", "ind"],
        LAC: [
            "la clippers",
            "los angeles clippers",
            "clippers",
            "clippers los angeles",
            "lac",
        ],
        LAL: [
            "la lakers",
            "los angeles lakers",
            "lakers",
            "lakers los angeles",
            "lal",
        ],
        MEM: [
            "memphis",
            "grizzlies",
            "memphis grizzlies",
            "grizzlies memphis",
            "mem",
        ],
        MIA: ["miami", "heat", "miami heat", "heat miami", "mia"],
        MIL: [
            "milwaukee",
            "bucks",
            "milwaukee bucks",
            "bucks milwaukee",
            "mil",
        ],
        MIN: [
            "minnesota",
            "timberwolves",
            "wolves",
            "minnesota timberwolves",
            "timberwolves minnesota",
            "min",
        ],
        NOP: [
            "new orleans",
            "pelicans",
            "new orleans pelicans",
            "pelicans new orleans",
            "nola",
            "nop",
        ],
        NYK: [
            "new york",
            "knicks",
            "new york knicks",
            "knicks new york",
            "ny knicks",
            "nyk",
        ],
        OKC: [
            "oklahoma city",
            "thunder",
            "oklahoma city thunder",
            "thunder oklahoma city",
            "okc",
        ],
        ORL: ["orlando", "magic", "orlando magic", "magic orlando", "orl"],
        PHI: [
            "philadelphia",
            "sixers",
            "76ers",
            "philadelphia 76ers",
            "76ers philadelphia",
            "phi",
        ],
        PHX: ["phoenix", "suns", "phoenix suns", "suns phoenix", "phx"],
        POR: [
            "portland",
            "blazers",
            "trail blazers",
            "portland trail blazers",
            "trail blazers portland",
            "por",
        ],
        SAC: [
            "sacramento",
            "kings",
            "sacramento kings",
            "kings sacramento",
            "sac",
        ],
        SAS: [
            "san antonio",
            "spurs",
            "san antonio spurs",
            "spurs san antonio",
            "sas",
        ],
        TOR: [
            "toronto",
            "raptors",
            "toronto raptors",
            "raptors toronto",
            "tor",
        ],
        UTA: ["utah", "jazz", "utah jazz", "jazz utah", "uta"],
        WAS: [
            "washington",
            "wizards",
            "washington wizards",
            "wizards washington",
            "was",
        ],
    };

    name = name.toLowerCase().trim();
    for (const [team, aliases] of Object.entries(teamAliases)) {
        if (aliases.some((alias) => name.includes(alias))) {
            return team;
        }
    }
    return name;
};

const getPlayerPropsData = async (): Promise<PropLine[]> => {
    console.log("[PlayerPropsProvider] Starting getPlayerPropsData");
    const API_KEY = process.env.UNABATED_API_KEY;
    if (!API_KEY) {
        console.error(
            "[PlayerPropsProvider] UNABATED_API_KEY not found in environment variables"
        );
        throw new Error("UNABATED_API_KEY environment variable is not set");
    }

    const snapshotUrl = `https://partner-api.unabated.com/api/markets/playerProps?x-api-key=${API_KEY}`;
    console.log(
        "[PlayerPropsProvider] Fetching initial snapshot from Unabated"
    );

    try {
        // 1. Get the snapshot
        const response = await axios.get(snapshotUrl);
        console.log(
            "[PlayerPropsProvider] Received snapshot response. Status:",
            response.status
        );
        let data = response.data;

        // Log the raw data structure
        console.log("[PlayerPropsProvider] Data structure:", {
            hasEvents: !!data.propsPeopleEvents,
            leagues: Object.keys(data.propsPeopleEvents || {}),
            totalPeople: Object.keys(data.people || {}).length,
        });

        const lastTimestamp = data.lastTimestamp;
        console.log(
            "[PlayerPropsProvider] Last timestamp from snapshot:",
            lastTimestamp
        );

        // 2. If we have a timestamp, get changes and merge them into our data
        if (lastTimestamp) {
            console.log(
                "[PlayerPropsProvider] Fetching changes since:",
                lastTimestamp
            );
            const changesUrl = `https://partner-api.unabated.com/api/markets/playerProps/changes/${lastTimestamp}?x-api-key=${API_KEY}`;
            const changesResponse = await axios.get(changesUrl);
            console.log(
                "[PlayerPropsProvider] Received changes response. Status:",
                changesResponse.status
            );
            const changesData = changesResponse.data;

            if (changesData.results) {
                console.log("[PlayerPropsProvider] Processing changes");
                if ("people" in changesData) {
                    data.people = { ...data.people, ...changesData.people };
                }
                if ("propsPeopleEvents" in changesData) {
                    Object.entries(
                        changesData.propsPeopleEvents as EventsByLeague
                    ).forEach(([leagueKey, leagueEvents]) => {
                        if (!(leagueKey in data.propsPeopleEvents)) {
                            data.propsPeopleEvents[leagueKey] = [];
                        }
                        leagueEvents.forEach((changedEvent: Event) => {
                            const eventId = changedEvent.eventId;
                            const events = data.propsPeopleEvents[leagueKey];
                            const existingIndex = events.findIndex(
                                (e: Event) => e.eventId === eventId
                            );
                            if (existingIndex !== -1) {
                                events[existingIndex] = changedEvent;
                            } else {
                                events.push(changedEvent);
                            }
                        });
                    });
                }
                console.log(
                    `[PlayerPropsProvider] Applied changes from timestamp: ${lastTimestamp}`
                );
            }
        }

        // 3. Process events and extract prop lines
        const filteredData: PropLine[] = [];
        const todayEst = getEstDateString();
        const tomorrowEst = format(
            new Date(getEstDate().getTime() + 24 * 60 * 60 * 1000),
            "yyyy-MM-dd"
        );
        console.log(
            `[PlayerPropsProvider] Processing events for date: ${todayEst} (EST), including early games on ${tomorrowEst}`
        );

        const people = data.people || {};
        const eventsByLeague = data.propsPeopleEvents || {};

        console.log(
            `[PlayerPropsProvider] Found ${Object.keys(eventsByLeague).length} leagues to process`
        );

        Object.entries(eventsByLeague as EventsByLeague).forEach(
            ([eventKey, events]) => {
                if (!eventKey.includes("lg3")) {
                    console.log(
                        `[PlayerPropsProvider] Skipping non-NBA league: ${eventKey}`
                    );
                    return;
                }

                console.log(
                    `[PlayerPropsProvider] Processing ${events.length} events for league: ${eventKey}`
                );

                events.forEach((event: Event) => {
                    const eventStartStr = event.eventStart;
                    if (!eventStartStr) {
                        console.log(
                            `[PlayerPropsProvider] Skipping event with no start time`
                        );
                        return;
                    }

                    // Parse event name to get teams
                    const teams = parseEventName(event.eventName);
                    console.log(
                        `[PlayerPropsProvider] Processing event: ${event.eventName}`
                    );
                    console.log(`[PlayerPropsProvider] Event teams:`, teams);

                    // Convert the event's UTC time to EST
                    const eventEstDate = getEstDateFromUtc(eventStartStr);
                    const todayEst = getEstDateString();
                    const tomorrowEst = format(
                        new Date(getEstDate().getTime() + 24 * 60 * 60 * 1000),
                        "yyyy-MM-dd"
                    );

                    console.log(`[PlayerPropsProvider] Time comparison:
                    Event EST date: ${eventEstDate}
                    Today EST: ${todayEst}
                    Tomorrow EST: ${tomorrowEst}
                    Raw event start: ${eventStartStr}
                `);

                    // Include games that are:
                    // 1. Starting today
                    // 2. Starting after midnight but before 6 AM tomorrow
                    if (
                        eventEstDate !== todayEst &&
                        eventEstDate !== tomorrowEst
                    ) {
                        console.log(
                            `[PlayerPropsProvider] Skipping event on different date: ${eventEstDate} (looking for ${todayEst} or ${tomorrowEst})`
                        );
                        return;
                    }

                    const personId = String(event.personId);
                    let playerName = "Unknown";
                    if (personId in people) {
                        const playerInfo = people[personId];
                        playerName =
                            `${playerInfo.firstName || ""} ${playerInfo.lastName || ""}`.trim();
                        if (!playerName) {
                            playerName = playerInfo.fullName || "Unknown";
                        }
                        console.log(
                            `[PlayerPropsProvider] Found player: ${playerName} (ID: ${personId})`
                        );
                    } else {
                        console.log(
                            `[PlayerPropsProvider] No player info found for ID: ${personId}`
                        );
                    }

                    // Add team information to the prop line
                    const propLine: PropLine = {
                        eventId: event.eventId,
                        eventStart: eventStartStr,
                        playerName,
                        eventName: event.eventName,
                        homeTeam: teams?.homeTeam || "",
                        awayTeam: teams?.awayTeam || "",
                        sportsbookId: undefined,
                        option: "",
                        points: undefined,
                        odds: undefined,
                        sourceFormat: undefined,
                        americanPrice: undefined,
                        modifiedOn: undefined,
                        propType: PropType.Points,
                        betTypeId: 73,
                    };

                    const marketLines =
                        event.propsMarketSourcesLines ||
                        event.propsMarketSourceLines;
                    if (!marketLines) {
                        console.log(
                            `[PlayerPropsProvider] No market lines found for player: ${playerName}`
                        );
                        return;
                    }

                    // Process each market line
                    Object.entries(marketLines).forEach(([mlKey, mlValue]) => {
                        let sideIndex: number | null = null;
                        try {
                            const sideStr = mlKey.split(":")[0];
                            sideIndex = parseInt(sideStr.replace("si", ""));
                        } catch {
                            console.log(
                                `[PlayerPropsProvider] Invalid market line key: ${mlKey}`
                            );
                            sideIndex = null;
                        }
                        const option =
                            sideIndex === null
                                ? "Unknown"
                                : sideIndex === 0
                                  ? "Over"
                                  : sideIndex === 1
                                    ? "Under"
                                    : "Unknown";

                        Object.entries(mlValue).forEach(([betKey, betData]) => {
                            const betType = betData.betTypeId;
                            let propType: PropType | undefined;

                            if (betType !== undefined) {
                                propType =
                                    BET_TYPE_TO_PROP_TYPE[
                                        parseInt(String(betType))
                                    ];
                            } else {
                                // Check betKey for type if betTypeId is not available
                                const betKeyLower = betKey.toLowerCase();
                                if (betKeyLower === "bt73")
                                    propType = PropType.Points;
                                else if (betKeyLower === "bt77")
                                    propType = PropType.Rebounds;
                                else if (betKeyLower === "bt70")
                                    propType = PropType.Assists;
                            }

                            if (!propType) {
                                console.log(
                                    `[PlayerPropsProvider] Skipping unknown prop type: ${betType || betKey} for ${playerName}`
                                );
                                return;
                            }

                            console.log(`[PlayerPropsProvider] Processing ${propType} prop for ${playerName}:
                            Value: ${betData.points}
                            Option: ${option}
                            Odds: ${betData.sourcePrice}
                            Sportsbook ID: ${betData.marketSourceId}
                        `);

                            propLine.sportsbookId = betData.marketSourceId;
                            propLine.option = option;
                            propLine.points = betData.points;
                            propLine.odds = betData.sourcePrice;
                            propLine.sourceFormat = betData.sourceFormat;
                            propLine.americanPrice = betData.americanPrice;
                            propLine.modifiedOn = betData.modifiedOn;
                            propLine.propType = propType;
                            propLine.betTypeId =
                                betType !== undefined
                                    ? parseInt(String(betType))
                                    : PROP_TYPE_TO_BET_TYPE[propType];

                            filteredData.push({ ...propLine });
                        });
                    });
                });
            }
        );

        console.log(
            `[PlayerPropsProvider] Total prop lines processed: ${filteredData.length}`
        );
        return filteredData;
    } catch (error) {
        console.error(
            "[PlayerPropsProvider] Error processing player props:",
            error
        );
        if (axios.isAxiosError(error)) {
            console.error("[PlayerPropsProvider] Axios error details:", {
                status: error.response?.status,
                statusText: error.response?.statusText,
                data: error.response?.data,
            });
        }
        throw error;
    }
};

const getPlayerPropsForTeam = (
    props: PropLine[],
    teamQuery: string
): PropLine[] => {
    const normalizedQuery = normalizeTeamName(teamQuery);
    console.log(
        `[PlayerPropsProvider] Looking for props with team: ${teamQuery} (normalized: ${normalizedQuery})`
    );

    // Find all games involving the queried team
    const teamGames = props.filter((prop) => {
        if (!prop.eventName) return false;

        const teams = parseEventName(prop.eventName);
        if (!teams) return false;

        const isTeamInGame =
            teams.homeTeam === normalizedQuery ||
            teams.awayTeam === normalizedQuery;
        if (isTeamInGame) {
            console.log(
                `[PlayerPropsProvider] Found game: ${prop.eventName} (${prop.eventId})`
            );
        }
        return isTeamInGame;
    });

    if (teamGames.length === 0) {
        console.log(
            `[PlayerPropsProvider] No games found for team: ${teamQuery}`
        );
        return [];
    }

    // Get unique event IDs for all games involving the team
    const eventIds = new Set(teamGames.map((game) => game.eventId));
    console.log(
        `[PlayerPropsProvider] Found ${eventIds.size} games for team: ${teamQuery}`
    );

    // Get all props from those games
    const gameProps = props.filter(
        (prop) => prop.eventId && eventIds.has(prop.eventId)
    );
    console.log(
        `[PlayerPropsProvider] Found ${gameProps.length} props for games involving ${teamQuery}`
    );

    // Sort props by player name for better readability
    return gameProps.sort((a, b) => a.playerName.localeCompare(b.playerName));
};

const getPropMovements = (props: PropLine[]): string => {
    console.log(
        `[PlayerPropsProvider] Analyzing movements for ${props.length} props`
    );

    // Get movements from the last hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    console.log(
        `[PlayerPropsProvider] Looking for movements since: ${oneHourAgo.toISOString()}`
    );

    // Get all relevant movements from cache
    const recentMovements: {
        player: string;
        propType: PropType;
        oldLine: number;
        newLine: number;
        oldOdds: number;
        newOdds: number;
        sportsbook: string;
        timestamp: string;
        moveSize: number;
    }[] = [];

    // Check propHistoryCache for movements
    Object.values(propHistoryCache).forEach((history) => {
        // Check movements for each prop type
        Object.entries(history.propTypes).forEach(([propType, propData]) => {
            const playerMovements = propData.lineMovements
                .filter((move) => new Date(move.timestamp) > oneHourAgo)
                .sort(
                    (a, b) =>
                        new Date(b.timestamp).getTime() -
                        new Date(a.timestamp).getTime()
                );

            if (playerMovements.length > 0) {
                // Group movements by sportsbook
                const sportsbookMovements = new Map<number, LineMovement[]>();
                playerMovements.forEach((move) => {
                    if (!sportsbookMovements.has(move.sportsbookId)) {
                        sportsbookMovements.set(move.sportsbookId, []);
                    }
                    sportsbookMovements.get(move.sportsbookId)!.push(move);
                });

                // Check each sportsbook's movements
                sportsbookMovements.forEach((moves, sbId) => {
                    // Sort by timestamp descending
                    moves.sort(
                        (a, b) =>
                            new Date(b.timestamp).getTime() -
                            new Date(a.timestamp).getTime()
                    );

                    // Compare first and last movement in the time window
                    const newest = moves[0];
                    const oldest = moves[moves.length - 1];

                    const moveSize = Math.abs(newest.points - oldest.points);
                    if (moveSize >= 0.5) {
                        recentMovements.push({
                            player: history.playerName,
                            propType: propType as PropType,
                            oldLine: oldest.points,
                            newLine: newest.points,
                            oldOdds: oldest.odds,
                            newOdds: newest.odds,
                            sportsbook: SPORTSBOOK_NAMES[sbId] || "Unknown",
                            timestamp: newest.timestamp,
                            moveSize,
                        });
                    }
                });
            }
        });
    });

    // Sort movements by size of line change (largest first)
    recentMovements.sort((a, b) => b.moveSize - a.moveSize);

    if (recentMovements.length === 0) {
        return "No significant prop movements found in the last hour.";
    }

    // Take the top movements (at least 3 if available)
    const topMovements = recentMovements.slice(
        0,
        Math.max(3, Math.min(5, recentMovements.length))
    );

    let output = "Significant Line Movements in the last hour:\n\n";
    topMovements.forEach((move) => {
        const direction = move.newLine > move.oldLine ? "UP" : "DOWN";
        const propTypeStr =
            move.propType.charAt(0).toUpperCase() + move.propType.slice(1);
        output += `${move.player} ${propTypeStr} (${move.sportsbook})\n`;
        output += `  ${direction} ${move.moveSize} ${move.propType}: ${move.oldLine} → ${move.newLine}\n`;
        output += `  Odds changed: ${formatOdds(move.oldOdds)} → ${formatOdds(move.newOdds)}\n\n`;
    });

    return output;
};

const formatOdds = (odds: number): string => {
    return odds > 0 ? `+${odds}` : odds.toString();
};

const formatPlayerProps = (props: PropLine[]): string => {
    console.log(`[PlayerPropsProvider] Formatting ${props.length} prop lines`);

    if (props.length === 0) {
        console.log("[PlayerPropsProvider] No props found");
        return "No NBA player props found for today.";
    }

    let output = "";
    const players = Array.from(new Set(props.map((p) => p.playerName)));
    console.log(
        `[PlayerPropsProvider] Found props for players: ${players.join(", ")}`
    );

    players.forEach((player) => {
        if (!player) return;

        console.log(`[PlayerPropsProvider] Processing props for ${player}`);
        const playerProps = props.filter((p) => p.playerName === player);
        if (playerProps.length === 0) return;

        output += `${player}:\n\n`;

        // Process each prop type
        Object.values(PropType).forEach((propType) => {
            const propsForType = playerProps.filter(
                (p) => p.propType === propType
            );
            if (propsForType.length === 0) return;

            output += `${propType.charAt(0).toUpperCase() + propType.slice(1)}:\n`;
            output += `${"Sportsbook".padEnd(15)} ${"Over".padStart(8)} ${"Under".padStart(8)}\n`;
            output += "-".repeat(33) + "\n";

            // Group by points line
            const propsByPoints = new Map<number, PropLine[]>();
            propsForType.forEach((prop) => {
                if (prop.points === undefined) return;
                if (!propsByPoints.has(prop.points)) {
                    propsByPoints.set(prop.points, []);
                }
                propsByPoints.get(prop.points)!.push(prop);
            });

            // Sort points lines
            const sortedPoints = Array.from(propsByPoints.keys()).sort(
                (a, b) => a - b
            );

            sortedPoints.forEach((points) => {
                const pointProps = propsByPoints.get(points)!;

                // Group by sportsbook
                const sportsbookLines = new Map<
                    number,
                    { over?: PropLine; under?: PropLine }
                >();

                pointProps.forEach((prop) => {
                    if (!prop.sportsbookId) return;

                    if (!sportsbookLines.has(prop.sportsbookId)) {
                        sportsbookLines.set(prop.sportsbookId, {});
                    }

                    const lines = sportsbookLines.get(prop.sportsbookId)!;
                    if (prop.option === "Over") {
                        lines.over = prop;
                    } else if (prop.option === "Under") {
                        lines.under = prop;
                    }
                });

                // Sort sportsbooks by name and format output
                Array.from(sportsbookLines.entries())
                    .sort(([idA], [idB]) => {
                        const nameA = SPORTSBOOK_NAMES[idA] || "";
                        const nameB = SPORTSBOOK_NAMES[idB] || "";
                        return nameA.localeCompare(nameB);
                    })
                    .forEach(([sbId, lines]) => {
                        const sbName = SPORTSBOOK_NAMES[sbId];
                        if (!sbName) return;

                        const overOdds = lines.over
                            ? toAmericanOdds(
                                  lines.over.odds,
                                  lines.over.sourceFormat,
                                  lines.over.americanPrice
                              )
                            : null;
                        const underOdds = lines.under
                            ? toAmericanOdds(
                                  lines.under.odds,
                                  lines.under.sourceFormat,
                                  lines.under.americanPrice
                              )
                            : null;

                        const overStr =
                            overOdds !== null
                                ? overOdds > 0
                                    ? "+" + overOdds
                                    : overOdds.toString()
                                : "N/A";
                        const underStr =
                            underOdds !== null
                                ? underOdds > 0
                                    ? "+" + underOdds
                                    : underOdds.toString()
                                : "N/A";

                        // Only show lines if we have at least one valid odds
                        if (overOdds !== null || underOdds !== null) {
                            output += `${sbName.padEnd(15)} ${points.toFixed(1).padStart(4)} ${overStr.padStart(8)} ${underStr.padStart(8)}\n`;
                        }

                        // Log for debugging
                        console.log(`[PlayerPropsProvider] ${player} ${propType} ${points} @ ${sbName}:
                            Over: ${JSON.stringify(lines.over)}
                            Under: ${JSON.stringify(lines.under)}
                            Processed: ${overStr}/${underStr}
                        `);
                    });

                output += "\n";
            });
            output += "\n";
        });
    });

    console.log("[PlayerPropsProvider] Finished formatting props data");
    return output.trim();
};

// Add function to track line movements
const trackLineMovement = (
    propHistory: { [key: string]: PlayerPropHistory },
    newLine: PropLine
): void => {
    if (!newLine.playerName || !newLine.eventId) {
        console.log(`[PlayerPropsProvider] Skipping invalid line:`, newLine);
        return;
    }

    const key = `${newLine.playerName}_${newLine.eventId}`;
    console.log(`[PlayerPropsProvider] Processing movement for key: ${key}`);

    const existingHistory = propHistory[key] || {
        playerName: newLine.playerName,
        eventId: newLine.eventId,
        eventStart: newLine.eventStart,
        propTypes: {
            [PropType.Points]: { lineMovements: [], currentLines: {} },
            [PropType.Rebounds]: { lineMovements: [], currentLines: {} },
            [PropType.Assists]: { lineMovements: [], currentLines: {} },
        },
    };

    // Update current lines
    if (newLine.sportsbookId && newLine.points !== undefined) {
        console.log(
            `[PlayerPropsProvider] Checking for movement at ${SPORTSBOOK_NAMES[newLine.sportsbookId]}`
        );

        const currentLine = existingHistory.propTypes[newLine.propType]
            .currentLines[newLine.sportsbookId] || {
            points: 0,
            overOdds: 0,
            underOdds: 0,
            lastUpdated: "",
        };

        const newMovement = {
            points: newLine.points,
            odds: newLine.odds || 0,
            timestamp: newLine.modifiedOn || new Date().toISOString(),
            sportsbookId: newLine.sportsbookId,
            option: newLine.option,
            propType: newLine.propType,
        };

        // Check if there's actually been a change
        const hasChanged =
            (newLine.option === "Over" &&
                newMovement.odds !== currentLine.overOdds) ||
            (newLine.option === "Under" &&
                newMovement.odds !== currentLine.underOdds) ||
            newMovement.points !== currentLine.points;

        if (hasChanged) {
            console.log(`[PlayerPropsProvider] Detected movement:`, {
                old: currentLine,
                new: newMovement,
            });

            existingHistory.propTypes[newLine.propType].lineMovements.push(
                newMovement
            );

            if (newLine.option === "Over") {
                currentLine.overOdds = newMovement.odds;
            } else if (newLine.option === "Under") {
                currentLine.underOdds = newMovement.odds;
            }
            currentLine.points = newMovement.points;
            currentLine.lastUpdated = newMovement.timestamp;
        }

        existingHistory.propTypes[newLine.propType].currentLines[
            newLine.sportsbookId
        ] = currentLine;
    }

    propHistory[key] = existingHistory;
    console.log(
        `[PlayerPropsProvider] Updated history for ${key}:`,
        existingHistory
    );
};

export interface ExtendedProvider extends Provider {
    name: string;
}

// First, all the type definitions and variables
let isInitialized = false;
const POLL_INTERVAL = 2 * 60 * 1000; // 2 minutes
let pollInterval: NodeJS.Timeout | null = null;
let propHistoryCache: { [key: string]: PlayerPropHistory } = {};
let propsCache: PropLine[] = [];
let lastPropsCacheUpdate: number = 0;

// Database connection
const sql = postgres(process.env.DATABASE_URL || "", {
    ssl: "require",
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
    max_lifetime: 60 * 30,
});

// Then all the helper functions
const cleanup = () => {
    if (pollInterval) {
        clearInterval(pollInterval);
        pollInterval = null;
    }
    isInitialized = false;
};

// Add function to save cache to database
const savePropHistoryToDb = async () => {
    try {
        const values = Object.entries(propHistoryCache).map(
            ([propId, data]) => ({
                prop_id: String(propId),
                player_name: data.playerName,
                prop_type: Object.keys(data.propTypes)[0], // Get first prop type
                line_history: JSON.stringify(data.propTypes),
                updated_at: new Date().toISOString(),
            })
        );

        if (values.length === 0) {
            console.log("No values to save to database");
            return;
        }

        await sql`
            INSERT INTO player_prop_history ${sql(values)}
            ON CONFLICT (prop_id)
            DO UPDATE SET
                line_history = EXCLUDED.line_history,
                updated_at = EXCLUDED.updated_at
        `;
        console.log("Player prop history cache saved to database");
    } catch (error) {
        console.error(
            "Error saving player prop history to database. Details:",
            {
                error: error instanceof Error ? error.message : "Unknown error",
                stack: error instanceof Error ? error.stack : undefined,
                values: propHistoryCache,
            }
        );
    }
};

// Add function to clear database
const clearPropHistoryDb = async () => {
    try {
        await sql`TRUNCATE TABLE player_prop_history`;
        console.log("[PlayerPropsProvider] Cleared prop history database");
        propHistoryCache = {}; // Also clear the cache
    } catch (error) {
        console.error(
            "[PlayerPropsProvider] Error clearing prop history database:",
            error
        );
    }
};

// Modify initializeProvider to include daily cleanup
const initializeProvider = async () => {
    if (isInitialized) return;

    console.log(
        "[PlayerPropsProvider] Initializing provider and starting polling"
    );

    // Schedule daily cleanup at 12am EST
    const scheduleNextCleanup = () => {
        const now = new Date();
        const est = new Date(
            now.toLocaleString("en-US", { timeZone: "America/New_York" })
        );
        const tomorrow = new Date(est);
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(0, 0, 0, 0);

        const msUntilMidnight = tomorrow.getTime() - est.getTime();
        setTimeout(async () => {
            await clearPropHistoryDb();
            scheduleNextCleanup(); // Schedule next day's cleanup
        }, msUntilMidnight);
    };

    scheduleNextCleanup();

    // Load cache from database
    try {
        const dbCache = await sql`
            SELECT * FROM player_prop_history
        `;
        propHistoryCache = dbCache.reduce((acc, row) => {
            acc[row.prop_id] = {
                playerName: row.player_name,
                propType: row.prop_type,
                propTypes: JSON.parse(row.line_history),
            };
            return acc;
        }, {});
        console.log("[PlayerPropsProvider] Loaded cache from database");
    } catch (error) {
        console.error(
            "[PlayerPropsProvider] Error loading cache from database:",
            error
        );
    }

    // Initial data fetch
    const initialProps = await getPlayerPropsData();
    propsCache = initialProps;
    lastPropsCacheUpdate = Date.now();

    // Start polling
    pollInterval = setInterval(async () => {
        try {
            await pollForUpdates();
            await savePropHistoryToDb(); // Save to database after each update
        } catch (error) {
            console.error("[PlayerPropsProvider] Polling error:", error);
        }
    }, POLL_INTERVAL);

    isInitialized = true;
};

// Finally, export the provider
export const playerPropsProvider = {
    name: "playerProps",
    get: async (
        runtime: IAgentRuntime,
        message: Memory,
        state?: State
    ): Promise<string> => {
        // Initialize on first use
        if (!isInitialized) {
            await initializeProvider();
        }

        // Now we can use the cache directly - no need to check if empty
        const messageText = (message.content?.text || "").toLowerCase();
        console.log("[PlayerPropsProvider] Processing message:", messageText);

        // Extract common elements we'll need for movement queries
        const propType = extractPropType(messageText) || PropType.Points;
        const timeMatch = messageText.match(
            /(?:last|past)\s+(\d+)\s*(?:min(?:ute)?s?|hours?)/i
        );
        const minutes = timeMatch
            ? timeMatch[0].includes("hour")
                ? parseInt(timeMatch[1]) * 60
                : parseInt(timeMatch[1])
            : 60;

        // Check for movement queries
        if (
            messageText.match(
                /\b(?:move|movement|moved|moving|changes?|changing|changed|shifts?|shifting|shifted|movers?)\b/i
            )
        ) {
            console.log("[PlayerPropsProvider] Detected movement query");

            // Check for biggest movers query
            if (
                messageText.match(/\b(?:biggest|largest|most|significant)\b/i)
            ) {
                console.log(
                    `[PlayerPropsProvider] Looking for biggest ${propType} movers in last ${minutes} minutes`
                );
                const movers = getBiggestMovers(propType, minutes);
                return formatBiggestMovers(movers);
            }

            // Check for player-specific movement
            const playerName = extractPlayerName(messageText);
            if (playerName) {
                console.log(
                    `[PlayerPropsProvider] Looking for ${playerName}'s ${propType} movements in last ${minutes} minutes`
                );
                const movements = getMovementsInTimeframe(
                    playerName,
                    propType,
                    minutes
                );
                return `Line movements for ${playerName}'s ${propType} in the last ${minutes} minutes:\n\n${formatMovements(movements)}`;
            }

            // Check for team-specific movement
            const teamQuery = extractTeamName(messageText);
            if (teamQuery) {
                console.log(
                    `[PlayerPropsProvider] Found team movement query for: ${teamQuery}`
                );
                const teamProps = getPlayerPropsForTeam(propsCache, teamQuery);
                return getPropMovements(teamProps);
            }

            // If no specific query, show all movements
            return getPropMovements(propsCache);
        }

        // Use cached props for all operations
        const props = propsCache;
        const cacheAge = Math.round((Date.now() - lastPropsCacheUpdate) / 1000);
        console.log(
            `[PlayerPropsProvider] Using ${props.length} props from cache, last updated ${cacheAge}s ago`
        );

        // Filter props by type if specified
        const filteredProps = propType
            ? props.filter((p) => p.propType === propType)
            : props;

        // Try to extract team name first
        const teamQuery = extractTeamName(messageText);
        if (teamQuery) {
            console.log(
                `[PlayerPropsProvider] Found team query for: ${teamQuery}`
            );
            const teamProps = getPlayerPropsForTeam(filteredProps, teamQuery);
            if (teamProps.length === 0) {
                return `No ${propType || ""} props found for ${teamQuery}`;
            }
            const propTypeStr = propType ? `${propType} Props` : "Props";
            return `${propTypeStr} for ${teamQuery} game:\n\n${formatPlayerProps(teamProps)}`;
        }

        // Then try to extract player name and sportsbook
        const playerName = extractPlayerName(messageText);
        const sportsbookId = extractSportsbook(messageText);

        if (playerName) {
            console.log(
                `[PlayerPropsProvider] Found player query for: ${playerName}`
            );
            const playerProps = getPlayerProps(filteredProps, playerName);
            const propTypeStr = propType ? `${propType} Props` : "Props";

            if (sportsbookId) {
                const sbName = SPORTSBOOK_NAMES[sportsbookId];
                return `${propTypeStr} for ${playerName} at ${sbName}:\n\n${getCurrentLine(playerProps, playerName, sportsbookId)}`;
            }

            return `${propTypeStr} for ${playerName}:\n\n${getCurrentLine(playerProps, playerName)}`;
        }

        // Default to showing all props
        const propTypeStr = propType ? `NBA ${propType} Props` : "NBA Props";
        return `${propTypeStr}:\n\n${formatPlayerProps(filteredProps)}`;
    },
    cleanup,
};

// Add helper function to clean player names
const cleanPlayerName = (name: string): string => {
    return (
        name
            .toLowerCase()
            // Remove possessives and plurals
            .replace(/['']s\b/g, "")
            .replace(/s\b/g, "")
            // Remove common words that aren't part of names
            .replace(
                /\b(show|me|get|find|about|the|prop|props|market|markets|line|lines|point|points|rebound|rebounds|assist|assists|across|sportsbooks|please)\b/g,
                ""
            )
            .trim()
            // Remove extra spaces
            .replace(/\s+/g, " ")
    );
};

const getPlayerProps = (props: PropLine[], playerQuery: string): PropLine[] => {
    const cleanedQuery = cleanPlayerName(playerQuery);
    console.log(
        `[PlayerPropsProvider] Looking for props for player: ${playerQuery}`
    );
    console.log(`[PlayerPropsProvider] Cleaned query: ${cleanedQuery}`);

    // Get all unique player names for fuzzy matching
    const allPlayerNames = Array.from(new Set(props.map((p) => p.playerName)));
    console.log(
        `[PlayerPropsProvider] Available players: ${allPlayerNames.join(", ")}`
    );

    // First try exact matches (case insensitive)
    let matchingProps = props.filter(
        (prop) => cleanPlayerName(prop.playerName) === cleanedQuery
    );

    // If no exact matches, try partial word matches
    if (matchingProps.length === 0) {
        console.log(
            `[PlayerPropsProvider] No exact matches, trying partial matches`
        );
        const queryWords = cleanedQuery
            .split(" ")
            .filter((word) => word.length > 2);

        matchingProps = props.filter((prop) => {
            const playerWords = cleanPlayerName(prop.playerName).split(" ");
            // Match if any word in the player's name matches any word in the query
            return queryWords.some((queryWord) =>
                playerWords.some(
                    (playerWord) =>
                        playerWord.includes(queryWord) ||
                        queryWord.includes(playerWord)
                )
            );
        });
    }

    // If still no matches, try more lenient matching
    if (matchingProps.length === 0) {
        console.log(
            `[PlayerPropsProvider] No partial matches, trying fuzzy matches`
        );
        matchingProps = props.filter((prop) => {
            const cleanedPropName = cleanPlayerName(prop.playerName);
            // Match if the cleaned name contains any part of the query or vice versa
            return (
                cleanedPropName.includes(cleanedQuery) ||
                cleanedQuery.includes(cleanedPropName)
            );
        });
    }

    console.log(
        `[PlayerPropsProvider] Found ${matchingProps.length} props for query "${playerQuery}"`
    );
    matchingProps.forEach((prop) => {
        console.log(
            `[PlayerPropsProvider] Found prop: ${prop.playerName} - ${prop.points} ${prop.option}`
        );
    });

    return matchingProps;
};

const getCurrentLine = (
    props: PropLine[],
    playerName: string,
    sportsbookId?: number
): string => {
    const playerProps = getPlayerProps(props, playerName);
    if (playerProps.length === 0) {
        return `No current lines found for ${playerName}`;
    }

    // Filter for specific sportsbook if provided
    const filteredProps = sportsbookId
        ? playerProps.filter((prop) => prop.sportsbookId === sportsbookId)
        : playerProps;

    if (filteredProps.length === 0) {
        const sbName = sportsbookId ? SPORTSBOOK_NAMES[sportsbookId] : "";
        return `No current lines found for ${playerName} at ${sbName}`;
    }

    return formatPlayerProps(filteredProps);
};

// Add helper function to extract player name from query
const extractPlayerName = (message: string): string | null => {
    const patterns = [
        // Possessive form queries with prop types
        /(?:what(?:'s| is) )?([a-z\s]+?)(?:'s|s'|')\s+(?:line|prop|points?|rebounds?|assists?|number|market)/i,
        // Direct queries with prepositions and prop types
        /(?:line|prop|points?|rebounds?|assists?|market|odds?)(?:\s+(?:for|on|about))?\s+([a-z\s]+?)(?:\s+(?:at|on|in|from|right|now)|$)/i,
        // General queries with prop types
        /(?:show|get|find|check|see|about)\s+(?:me\s+)?(?:the\s+)?([a-z\s]+?)(?:\s+(?:line|prop|points?|rebounds?|assists?|market|odds?)|$)/i,
    ];

    for (const pattern of patterns) {
        const match = message.match(pattern);
        if (match && match[1]) {
            return match[1].trim();
        }
    }
    return null;
};

// Add helper function to extract sportsbook from query
const extractSportsbook = (message: string): number | undefined => {
    let sportsbookId: number | undefined;

    // First check for exact sportsbook mentions
    Object.entries(SPORTSBOOK_NAMES).forEach(([id, name]) => {
        const pattern = new RegExp(`\\b${name.toLowerCase()}\\b`, "i");
        if (pattern.test(message.toLowerCase())) {
            sportsbookId = parseInt(id);
        }
    });

    // If no exact match, try common variations
    if (!sportsbookId) {
        const variations: { [key: string]: number[] } = {
            mgm: [1],
            caesars: [2],
            dk: [4],
            draftkings: [4],
            fd: [7],
            fanduel: [7],
            rivers: [9],
            "365": [17],
            pin: [20],
            pinnacle: [20],
            bovada: [24],
            circa: [36],
            bol: [72],
            betonline: [72],
            bookmaker: [84],
            novig: [89],
            fliff: [91],
            prophet: [66],
            px: [66],
            sporttrade: [67],
        };

        Object.entries(variations).forEach(([variation, ids]) => {
            if (message.toLowerCase().includes(variation)) {
                sportsbookId = ids[0];
            }
        });
    }

    return sportsbookId;
};

// Add helper function to extract team name from query
const extractTeamName = (message: string): string | null => {
    // Common team name variations and abbreviations
    const teamPatterns = {
        ATL: /\b(?:hawks?|atlanta|atl)\b/i,
        BOS: /\b(?:celtics?|boston|bos)\b/i,
        BKN: /\b(?:nets?|brooklyn|bkn)\b/i,
        CHA: /\b(?:hornets?|charlotte|cha)\b/i,
        CHI: /\b(?:bulls?|chicago|chi)\b/i,
        CLE: /\b(?:cavaliers?|cavs?|cleveland|cle)\b/i,
        DAL: /\b(?:mavericks?|mavs?|dallas|dal)\b/i,
        DEN: /\b(?:nuggets?|denver|den)\b/i,
        DET: /\b(?:pistons?|detroit|det)\b/i,
        GSW: /\b(?:warriors?|golden state|gsw|gs)\b/i,
        HOU: /\b(?:rockets?|houston|hou)\b/i,
        IND: /\b(?:pacers?|indiana|ind)\b/i,
        LAC: /\b(?:clippers?|la clippers|los angeles clippers|lac)\b/i,
        LAL: /\b(?:lakers?|la lakers|los angeles lakers|lal)\b/i,
        MEM: /\b(?:grizzlies?|memphis|mem)\b/i,
        MIA: /\b(?:heat|miami|mia)\b/i,
        MIL: /\b(?:bucks?|milwaukee|mil)\b/i,
        MIN: /\b(?:timberwolves?|wolves?|minnesota|min)\b/i,
        NOP: /\b(?:pelicans?|new orleans|nop|nola)\b/i,
        NYK: /\b(?:knicks?|new york|ny|nyk)\b/i,
        OKC: /\b(?:thunder|oklahoma|okc)\b/i,
        ORL: /\b(?:magic|orlando|orl)\b/i,
        PHI: /\b(?:sixers?|76ers?|philadelphia|phi)\b/i,
        PHX: /\b(?:suns?|phoenix|phx)\b/i,
        POR: /\b(?:blazers?|trail blazers?|portland|por)\b/i,
        SAC: /\b(?:kings?|sacramento|sac)\b/i,
        SAS: /\b(?:spurs?|san antonio|sas)\b/i,
        TOR: /\b(?:raptors?|toronto|tor)\b/i,
        UTA: /\b(?:jazz|utah|uta)\b/i,
        WAS: /\b(?:wizards?|washington|was)\b/i,
    };

    // First try to find direct team mentions
    for (const [abbr, pattern] of Object.entries(teamPatterns)) {
        if (pattern.test(message)) {
            console.log(
                `[PlayerPropsProvider] Found team match: ${abbr} from pattern: ${pattern}`
            );
            return abbr;
        }
    }

    // If no direct match, try more complex patterns
    const complexPatterns = [
        // Team name followed by game/matchup indicators
        /(?:show|get|find|check)\s+(?:me\s+)?(?:the\s+)?([a-z\s]+?)(?:\s+(?:game|match|team|props?|lines?|odds?))/i,
        // Game/matchup indicators followed by team name
        /(?:in|for|from)\s+(?:the\s+)?([a-z\s]+?)(?:\s+(?:game|match|team)|\s*$)/i,
        // Team vs team patterns
        /([a-z\s]+?)\s+(?:vs\.?|versus|@|at|against)/i,
        /(?:vs\.?|versus|@|at|against)\s+([a-z\s]+?)(?:\s+|$)/i,
        // Tonight/today patterns
        /(?:tonight'?s?|today'?s?)\s+([a-z\s]+?)\s+(?:game|match)/i,
    ];

    for (const pattern of complexPatterns) {
        const match = message.match(pattern);
        if (match && match[1]) {
            const potentialTeam = match[1].trim().toLowerCase();
            // Check if this matches any team pattern
            for (const [abbr, teamPattern] of Object.entries(teamPatterns)) {
                if (teamPattern.test(potentialTeam)) {
                    console.log(
                        `[PlayerPropsProvider] Found team match from complex pattern: ${abbr}`
                    );
                    return abbr;
                }
            }
        }
    }

    return null;
};

// Add helper function to extract prop type from query
const extractPropType = (message: string): PropType | null => {
    const messageText = message.toLowerCase();

    // Check for specific prop type mentions
    if (messageText.match(/\b(?:point|points|pts|scoring)\b/i)) {
        return PropType.Points;
    }
    if (messageText.match(/\b(?:rebound|rebounds|reb|rbs|boards|board)\b/i)) {
        return PropType.Rebounds;
    }
    if (messageText.match(/\b(?:assist|assists|ast|dimes)\b/i)) {
        return PropType.Assists;
    }

    // Check for prop market without specific type (return null to show all types)
    if (messageText.match(/\b(?:prop|props|market|markets|line|lines)\b/i)) {
        return null;
    }

    // Default to points if no specific type mentioned
    return PropType.Points;
};

const pollForUpdates = async () => {
    try {
        console.log("[PlayerPropsProvider] Polling for updates...");

        // Check if we should clear cache for new day
        if (shouldClearCache()) {
            clearAllCaches();
        }

        const newProps = await getPlayerPropsData();
        const previousProps = propsCache;

        // Update main cache
        propsCache = newProps;
        lastPropsCacheUpdate = Date.now();

        // Track movements by comparing new and previous props
        newProps.forEach((prop) => {
            if (
                prop.points !== undefined &&
                prop.sportsbookId &&
                prop.playerName
            ) {
                const previousProp = previousProps.find(
                    (p) =>
                        p.playerName === prop.playerName &&
                        p.sportsbookId === prop.sportsbookId &&
                        p.propType === prop.propType
                );

                if (previousProp && previousProp.points !== prop.points) {
                    trackLineMovement(propHistoryCache, prop);
                }
            }
        });

        console.log(
            `[PlayerPropsProvider] Update complete. Cache size: ${Object.keys(propHistoryCache).length} entries`
        );
    } catch (error) {
        console.error(
            "[PlayerPropsProvider] Error polling for updates:",
            error
        );
    }
};

const getMovementsInTimeframe = (
    playerName: string,
    propType: PropType | null,
    minutes: number
): LineMovement[] => {
    const cutoffTime = new Date(Date.now() - minutes * 60 * 1000);

    // Get all movements for the player
    const playerMovements = Object.values(propHistoryCache)
        .filter(
            (history) =>
                history.playerName.toLowerCase() === playerName.toLowerCase()
        )
        .flatMap((history) => {
            if (propType) {
                return history.propTypes[propType].lineMovements;
            }
            return Object.values(history.propTypes).flatMap(
                (prop) => prop.lineMovements
            );
        })
        .filter((movement) => new Date(movement.timestamp) > cutoffTime)
        .sort(
            (a, b) =>
                new Date(b.timestamp).getTime() -
                new Date(a.timestamp).getTime()
        );

    return playerMovements;
};

// Add thresholds for both line and price movements
const MOVEMENT_THRESHOLDS = {
    lines: {
        [PropType.Points]: 1.0,
        [PropType.Rebounds]: 0.5,
        [PropType.Assists]: 0.5,
    },
    prices: {
        cents: 7, // Consider 7 cents of movement significant (e.g., -110 to -117)
    },
};

interface MoverInfo {
    playerName: string;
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
}

// First, let's make a type guard function
const isMoverInfo = (item: any): item is MoverInfo => {
    if (!item || typeof item.playerName !== "string") return false;

    // Must have at least one of lineMovement or priceMovement
    if (!item.lineMovement && !item.priceMovement) return false;

    // If has lineMovement, check its structure
    if (item.lineMovement) {
        if (
            typeof item.lineMovement.movement !== "number" ||
            typeof item.lineMovement.oldLine !== "number" ||
            typeof item.lineMovement.newLine !== "number"
        ) {
            return false;
        }
    }

    // If has priceMovement, check its structure
    if (item.priceMovement) {
        if (
            typeof item.priceMovement.movement !== "number" ||
            typeof item.priceMovement.oldPrice !== "number" ||
            typeof item.priceMovement.newPrice !== "number" ||
            typeof item.priceMovement.sportsbook !== "string"
        ) {
            return false;
        }
    }

    return true;
};

const getBiggestMovers = (
    propType: PropType,
    minutes: number,
    limit: number = 10
): MoverInfo[] => {
    const cutoffTime = new Date(Date.now() - minutes * 60 * 1000);
    const lineThreshold = MOVEMENT_THRESHOLDS.lines[propType];
    const priceThreshold = MOVEMENT_THRESHOLDS.prices.cents;

    return Object.entries(propHistoryCache)
        .map(([_, history]) => {
            const movements = history.propTypes[propType].lineMovements.filter(
                (m) => new Date(m.timestamp) > cutoffTime
            );

            if (movements.length < 2) return null;

            const oldestMove = movements[0];
            const newestMove = movements[movements.length - 1];

            const lineMovement = newestMove.points - oldestMove.points;
            const priceMovement = Math.abs(newestMove.odds - oldestMove.odds);

            // Only include if either line or price movement exceeds threshold
            if (
                Math.abs(lineMovement) < lineThreshold &&
                priceMovement < priceThreshold
            )
                return null;

            return {
                playerName: history.playerName,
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
        .filter(isMoverInfo) // Use the type guard function
        .sort((a, b) => {
            // Sort by largest movement (either line or price)
            const aMax = Math.max(
                a.lineMovement ? Math.abs(a.lineMovement.movement) : 0,
                a.priceMovement ? a.priceMovement.movement / 7 : 0 // Normalize price movements (changed from 15 to 7)
            );
            const bMax = Math.max(
                b.lineMovement ? Math.abs(b.lineMovement.movement) : 0,
                b.priceMovement ? b.priceMovement.movement / 7 : 0
            );
            return bMax - aMax;
        })
        .slice(0, limit);
};

const formatMovements = (movements: LineMovement[]): string => {
    if (movements.length === 0)
        return "No line movements found in this timeframe.";

    let output = "";
    movements.forEach((move) => {
        const time = new Date(move.timestamp).toLocaleTimeString();
        const sportsbook = move.sportsbookId
            ? SPORTSBOOK_NAMES[move.sportsbookId]
            : "Unknown";
        output += `${time} - ${sportsbook}: ${move.points} (${move.odds > 0 ? "+" : ""}${move.odds})\n`;
    });
    return output;
};

const formatBiggestMovers = (movers: MoverInfo[]): string => {
    if (movers.length === 0)
        return "No significant line or price movements found in this timeframe.";

    let output = "Biggest Movers:\n\n";
    movers.forEach((move) => {
        output += `${move.playerName}:\n`;
        if (move.lineMovement) {
            const direction = move.lineMovement.movement > 0 ? "UP" : "DOWN";
            output += `  Line: ${direction} ${Math.abs(move.lineMovement.movement)} (${move.lineMovement.oldLine} → ${move.lineMovement.newLine})\n`;
        }
        if (move.priceMovement) {
            output += `  Price: ${move.priceMovement.sportsbook}: ${move.priceMovement.oldPrice} → ${move.priceMovement.newPrice}\n`;
        }
        output += "\n";
    });
    return output;
};

// Function to check if it's time to clear cache (11 PM EST)
const shouldClearCache = (): boolean => {
    const estDate = new Date(
        new Date().toLocaleString("en-US", { timeZone: "America/New_York" })
    );
    return estDate.getHours() === 23 && estDate.getMinutes() === 0;
};

// Function to clear all caches
const clearAllCaches = () => {
    console.log("[PlayerPropsProvider] Clearing all caches for new day");
    propsCache = [];
    propHistoryCache = {};
    lastPropsCacheUpdate = 0;
};
