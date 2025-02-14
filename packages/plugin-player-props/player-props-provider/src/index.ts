// agent/src/providers/playerPropsProvider.ts
import axios from 'axios';
import { format } from 'date-fns';
import {
  Provider,
  IAgentRuntime,
  Memory,
  State,
  CacheOptions,
  Action
} from '@elizaos/core';

/**
 * --- TYPES & CONSTANTS ---
 */
interface SportsbookNames {
  [key: number]: string;
}

const SPORTSBOOK_NAMES: SportsbookNames = {
  1: "BetMGM",
  2: "Caesars",
  4: "DraftKings",
  7: "FanDuel",
  9: "BetRivers",
  17: "Bet365",
  20: "Pinnacle",
  24: "Bovada",
  36: "Circa",
  72: "BetOnline",
  84: "Bookmaker",
  89: "NoVig",
  91: "Fliff",
  66: "ProphetX",
  67: "SportTrade"
};

interface BetData {
  betTypeId?: number;
  marketSourceId?: number;
  points?: number;
  sourcePrice?: number;
  modifiedOn?: string;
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

export interface PropLine {
  eventId?: number;
  eventStart?: string;
  playerName: string;
  sportsbookId?: number;
  option: string;
  points?: number;
  odds?: number;
  modifiedOn?: string;
}

interface EventsByLeague {
  [key: string]: Event[];
}

interface ApiResponse {
  data: {
    lastTimestamp?: string;
    people?: { [key: string]: Person };
    propsPeopleEvents?: EventsByLeague;
  };
}

interface SportsbookLine {
  Over: string;
  Under: string;
}

interface SportsbookLines {
  [key: string]: SportsbookLine;
}

/**
 * --- HELPER FUNCTIONS ---
 */
const parseEventDatetime = (dtStr: string): Date => {
  // Remove trailing 'Z' if present (assumes UTC)
  if (dtStr.endsWith("Z")) {
    dtStr = dtStr.slice(0, -1);
  }
  return new Date(dtStr);
};

const toAmericanOdds = (odds: number | undefined): number | null => {
  if (odds === undefined || odds === 0) {
    return null;
  }
  try {
    // If odds already look like American odds
    if (Math.abs(odds) >= 100 && Math.abs(odds) <= 1000) {
      return Math.round(odds);
    }
    // If odds are in decimal format
    if (odds > 1.0 && odds < 10.0) {
      if (odds >= 2.0) {
        return Math.round((odds - 1) * 100);
      } else {
        return Math.round(-100 / (odds - 1));
      }
    }
    // If odds represent a probability (e.g. 0.536)
    if (odds >= 0.1 && odds <= 0.99) {
      const decimal = 1 / odds;
      if (decimal >= 2.0) {
        return Math.round((decimal - 1) * 100);
      } else {
        return Math.round(-100 / (decimal - 1));
      }
    }
    if (Math.abs(odds) > 1000) {
      return null;
    }
    return null;
  } catch {
    return null;
  }
};

/**
 * --- CORE FUNCTION TO FETCH AND PROCESS PLAYER PROPS ---
 */
const API_KEY = "8c18ccb8a85c4551a0724ddff439b5a5"; // Replace with your API key

const getPlayerPropsData = async (): Promise<PropLine[]> => {
  const snapshotUrl = `https://partner-api.unabated.com/api/markets/playerProps?x-api-key=${API_KEY}`;

  try {
    // 1. Get the snapshot
    const response = await axios.get(snapshotUrl);
    let data = response.data;
    const lastTimestamp = data.lastTimestamp;

    // 2. If we have a timestamp, get changes and merge them into our data
    if (lastTimestamp) {
      const changesUrl = `https://partner-api.unabated.com/api/markets/playerProps/changes/${lastTimestamp}?x-api-key=${API_KEY}`;
      const changesResponse = await axios.get(changesUrl);
      const changesData = changesResponse.data;

      if (changesData.results) {
        if ('people' in changesData) {
          data.people = { ...data.people, ...changesData.people };
        }
        if ('propsPeopleEvents' in changesData) {
          Object.entries(changesData.propsPeopleEvents as EventsByLeague).forEach(([leagueKey, leagueEvents]) => {
            if (!(leagueKey in data.propsPeopleEvents)) {
              data.propsPeopleEvents[leagueKey] = [];
            }
            leagueEvents.forEach((changedEvent: Event) => {
              const eventId = changedEvent.eventId;
              const events = data.propsPeopleEvents[leagueKey];
              const existingIndex = events.findIndex((e: Event) => e.eventId === eventId);
              if (existingIndex !== -1) {
                events[existingIndex] = changedEvent;
              } else {
                events.push(changedEvent);
              }
            });
          });
        }
        console.log(`Applied changes from timestamp: ${lastTimestamp}`);
      }
    }

    // 3. Process events and extract prop lines
    const filteredData: PropLine[] = [];
    const todayUTC = new Date().toISOString().split('T')[0];
    console.log(`Looking for events on date: ${todayUTC}`);

    const people = data.people || {};
    const eventsByLeague = data.propsPeopleEvents || {};

    Object.entries(eventsByLeague as EventsByLeague).forEach(([eventKey, events]) => {
      // Only process NBA events (for example, key contains "lg3")
      if (!eventKey.includes("lg3")) {
        return;
      }
      events.forEach((event: Event) => {
        const eventStartStr = event.eventStart;
        if (!eventStartStr) return;

        const eventDt = parseEventDatetime(eventStartStr);
        let eventDate = format(eventDt, 'yyyy-MM-dd');
        // Adjust date if game is before noon UTC (could be considered previous day)
        if (eventDt.getUTCHours() < 12) {
          const prevDate = new Date(eventDt);
          prevDate.setDate(prevDate.getDate() - 1);
          eventDate = format(prevDate, 'yyyy-MM-dd');
        }
        if (eventDate !== todayUTC) {
          return;
        }

        // Lookup player name from people data
        const personId = String(event.personId);
        let playerName = 'Unknown';
        if (personId in people) {
          const playerInfo = people[personId];
          playerName = `${playerInfo.firstName || ''} ${playerInfo.lastName || ''}`.trim();
          if (!playerName) {
            playerName = playerInfo.fullName || 'Unknown';
          }
        }

        // Get market lines from either of the two possible keys
        const marketLines = event.propsMarketSourcesLines || event.propsMarketSourceLines;
        if (!marketLines) return;

        // Process each market line
        Object.entries(marketLines).forEach(([mlKey, mlValue]) => {
          let sideIndex: number | null = null;
          try {
            const sideStr = mlKey.split(":")[0]; // e.g., "si0"
            sideIndex = parseInt(sideStr.replace("si", ""));
          } catch {
            sideIndex = null;
          }
          const option = sideIndex === null ? "Unknown" :
            sideIndex === 0 ? "Over" :
            sideIndex === 1 ? "Under" : "Unknown";

          Object.entries(mlValue).forEach(([betKey, betData]) => {
            // Only process the "Points" prop – typically betTypeId 73 or key "bt73"
            const betType = betData.betTypeId;
            if (betType !== undefined) {
              try {
                if (parseInt(String(betType)) !== 73) {
                  return;
                }
              } catch {
                return;
              }
            } else if (betKey.toLowerCase() !== "bt73") {
              return;
            }

            filteredData.push({
              eventId: event.eventId,
              eventStart: eventStartStr,
              playerName,
              sportsbookId: betData.marketSourceId,
              option,
              points: betData.points,
              odds: betData.sourcePrice,
              modifiedOn: betData.modifiedOn
            });
          });
        });
      });
    });

    // Sort the results by player name and points
    filteredData.sort((a, b) => {
      if (a.playerName !== b.playerName) {
        return a.playerName.localeCompare(b.playerName);
      }
      return (a.points || 0) - (b.points || 0);
    });

    return filteredData;
  } catch (error) {
    console.error("Error processing player props:", error);
    throw error;
  }
};

const formatPlayerProps = (props: PropLine[]): string => {
  if (props.length === 0) {
    return "No NBA player props for Points found for today.";
  }
  let output = `NBA Player Props for Today:\nTotal props found: ${props.length}\n`;
  const players = Array.from(new Set(props.map(p => p.playerName)));
  players.forEach(player => {
    output += `\n${player}:\n`;
    const playerProps = props.filter(p => p.playerName === player);
    const pointsValues = Array.from(new Set(playerProps.map(p => p.points)));
    pointsValues.sort((a, b) => (a || 0) - (b || 0));
    pointsValues.forEach(points => {
      output += `\n${points} Points:\n`;
      const pointProps = playerProps.filter(p => p.points === points);
      const sportsbookLines: SportsbookLines = {};
      pointProps.forEach(row => {
        if (!row.sportsbookId || !(row.sportsbookId in SPORTSBOOK_NAMES)) return;
        const sportsbookName = SPORTSBOOK_NAMES[row.sportsbookId];
        if (!(sportsbookName in sportsbookLines)) {
          sportsbookLines[sportsbookName] = { Over: 'N/A', Under: 'N/A' };
        }
        const americanOdds = toAmericanOdds(row.odds);
        if (row.option === 'Over' || row.option === 'Under') {
          sportsbookLines[sportsbookName][row.option] =
            americanOdds !== null ? americanOdds.toString().padStart(6) : 'N/A';
        }
      });
      if (Object.keys(sportsbookLines).length > 0) {
        output += `${'Sportsbook'.padEnd(15)} ${'Over'.padStart(8)} ${'Under'.padStart(8)}\n`;
        output += "-".repeat(33) + "\n";
        Object.entries(sportsbookLines)
          .sort(([a], [b]) => a.localeCompare(b))
          .forEach(([book, odds]) => {
            output += `${book.padEnd(15)} ${odds.Over.padStart(8)} ${odds.Under.padStart(8)}\n`;
          });
      }
    });
  });
  return output;
};

/**
 * --- PROVIDER IMPLEMENTATION ---
 *
 * This provider implements the Eliza Provider interface. When its `get`
 * method is called, it first checks a cache (using runtime.cacheManager). If
 * cached player props data is available (and assumed fresh), it returns that.
 * Otherwise, it fetches the data using our getPlayerPropsData() function,
 * formats it, caches it for 10 minutes, and returns the result.
 */
export const PLAYER_PROPS_ACTION: Action = {
  name: "GET_PLAYER_PROPS",
  description: "Get NBA player props for today's games"
};

export const playerPropsProvider: Provider = {
  name: "playerProps",
  description: "Provides NBA player props data",
  actions: () => [PLAYER_PROPS_ACTION],
  get: async (runtime: IAgentRuntime, message: Memory, state?: State): Promise<string> => {
    try {
      const cacheKey = 'playerProps';

      // Try to retrieve from cache
      const cachedData = await runtime.cacheManager.get<string>(cacheKey);
      if (cachedData) {
        console.log("Returning cached player props data.");
        return cachedData;
      }

      // No cached data; fetch new player props data
      const propsData = await getPlayerPropsData();
      const formattedData = formatPlayerProps(propsData);

      // Store in cache with proper options
      await runtime.cacheManager.set(cacheKey, formattedData);
      return formattedData;
    } catch (error) {
      console.error("Error in playerPropsProvider:", error);
      return "Error retrieving player props data.";
    }
  }
};