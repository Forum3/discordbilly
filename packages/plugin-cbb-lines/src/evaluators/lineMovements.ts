import {
    Evaluator,
    IAgentRuntime,
    Memory,
    ModelClass,
    State,
    generateText,
    composeContext,
    elizaLogger,
    Provider,
    Handler,
    stringToUuid
} from "@elizaos/core";
import { setInterval } from "timers";

// Add required interfaces and constants
interface GameLine {
    eventId: number;
    eventStart: string;
    eventName?: string;
    homeTeam?: string;
    awayTeam?: string;
    sportsbookId?: number;
    betTypeId?: number;
    points?: number;
    odds?: number;
    modifiedOn?: string;
    option?: string;
    side?: string;
}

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
};

// Update sharp books constant and add minimum required sharp books
const SHARP_BOOKS = new Set([6, 7, 8]); // Circa, Pinnacle, Bookmaker
const MAJOR_SPORTSBOOKS = new Set([1, 2, 4, 20, 36, 86, 91]); // DraftKings, FanDuel, BetMGM, Caesars, ESPN Bet, Fanatics, Fliff
const MIN_SHARP_BOOKS_REQUIRED = 2;
const CHECK_INTERVAL_MINUTES = 2;  // Changed to 2 minutes to match provider
const LINE_MOVE_THRESHOLD = 1;  // Full point for spread moves
const TOTAL_MOVE_THRESHOLD = 1.5;  // Higher threshold for totals
const PRICE_MOVE_THRESHOLD = 10;  // 10 cents for price moves
const STEAM_WINDOW_MINUTES = 3;

// Add time window constant for movement tracking
const MOVEMENT_BASELINE_HOURS = 4; // Only consider movements within last 4 hours

// Store target channel info
const TARGET_CHANNEL = {
    id: process.env.LINE_MOVEMENTS_CHANNEL_ID || "1316443397376184330",
    name: "line-movements"
};

// Track already alerted movements to prevent duplicates
interface AlertedMovement {
    eventName: string;
    betType: string;
    side: string;
    oldLine: number;
    newLine: number;
    timestamp: number;
}

const alertedMovements: AlertedMovement[] = [];
const MOVEMENT_MEMORY_MINUTES = 60; // How long to remember movements

// Helper function to check if movement was already alerted
const wasMovementAlerted = (move: any): boolean => {
    const now = Date.now();
    // Clean up old movements first
    while (alertedMovements.length > 0 &&
           now - alertedMovements[0].timestamp > MOVEMENT_MEMORY_MINUTES * 60 * 1000) {
        alertedMovements.shift();
    }

    return alertedMovements.some(alerted => {
        if (alerted.eventName !== move.eventName ||
            alerted.betType !== move.details.betType) {
            return false;
        }

        // For spreads, check side and movement
        if (move.details.betType === "Spread") {
            // Only compare movements on the same side
            if (move.details.side !== alerted.side) {
                return false;
            }

            return !isSignificantSpreadMove(alerted.oldLine, move.details.oldLine, move.details.side) &&
                   !isSignificantSpreadMove(alerted.newLine, move.details.newLine, move.details.side);
        }

        // For other bet types, use exact comparison
        return alerted.oldLine === move.details.oldLine &&
               alerted.newLine === move.details.newLine;
    });
};

// Helper function to record an alerted movement
const recordMovement = (move: any) => {
    alertedMovements.push({
        eventName: move.eventName,
        betType: move.details.betType,
        side: move.details.side,
        oldLine: move.details.oldLine,
        newLine: move.details.newLine,
        timestamp: Date.now()
    });
};

// Helper function to check if game is today
const isGameToday = (eventStart: string): boolean => {
    const eventDate = new Date(eventStart);
    const estDate = new Date(eventDate.toLocaleString("en-US", { timeZone: "America/New_York" }));
    const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));

    // If game is before 6 AM EST next day, consider it today's game
    if (estDate.getHours() < 6) {
        estDate.setDate(estDate.getDate() - 1);
    }

    return estDate.toDateString() === now.toDateString();
};

// Single global last check time
let lastGlobalCheck = 0;

interface LineMove {
    eventName: string;
    betType: string;
    oldLine: number;
    newLine: number;
    oldPrice: number;
    newPrice: number;
    sportsbook: string;
    timestamp: string;
}

// Add helper to determine if two movements are on the same side
const isSameSide = (line1: number, line2: number, side: string): boolean => {
    if (side === "home/under") {
        return line1 < 0 && line2 < 0;
    } else if (side === "away/over") {
        return line1 > 0 && line2 > 0;
    }
    return false;
};

// Update isSignificantSpreadMove to compare movements on the same side
const isSignificantSpreadMove = (oldLine: number, newLine: number, side: string): boolean => {
    // Only compare lines on the same side
    if (!isSameSide(oldLine, newLine, side)) {
        return false;
    }

    // For spreads, we compare the absolute values since -7 to -7.5 is the same magnitude as +7 to +7.5
    return Math.abs(Math.abs(oldLine) - Math.abs(newLine)) >= LINE_MOVE_THRESHOLD;
};

// Add helper to get the side label for a line
const getSpreadSide = (line: number): string => {
    return line < 0 ? "home/under" : "away/over";
};

// Update the template to focus on spreads and totals
const lineMovementsTemplate = `
TASK: Analyze line movements and identify when sharp books (Pinnacle, Circa, Bookmaker) move together against the market.

# INSTRUCTIONS
- ONLY alert when at least ${MIN_SHARP_BOOKS_REQUIRED} sharp books (Pinnacle, Circa, Bookmaker) move together:
  * NEVER alert on single sharp book movements
  * Must have at least ${MIN_SHARP_BOOKS_REQUIRED} sharp books moving to the same line
  * All sharp book moves must occur within ${STEAM_WINDOW_MINUTES} minutes of each other
  * For spreads: Movement must be ${LINE_MOVE_THRESHOLD} points or more from current market consensus
  * For totals: Movement must be ${TOTAL_MOVE_THRESHOLD} points or more from current market consensus
  * Only consider movements within the last ${MOVEMENT_BASELINE_HOURS} hours
- Track both spread and total movements:
  * For spreads:
    - Track home and away sides separately
    - Only compare movements within the same side (e.g. -7.5 to -7 for home team, or +7.5 to +7 for away team)
    - Ensure at least ${MIN_SHARP_BOOKS_REQUIRED} sharp books are moving the same side in the same direction
    - Do NOT compare opposite sides (e.g. -7 vs +7)
  * For totals: Compare exact point values (over/under)
- Do NOT alert on:
  * Single sharp book movements (must have at least ${MIN_SHARP_BOOKS_REQUIRED})
  * Movements only involving retail books
  * Cases where sharp books are following retail books
  * Comparing opposite sides of spreads
  * Movements older than ${MOVEMENT_BASELINE_HOURS} hours
- Focus on divergences between sharp books and retail market prices

Recent Line Movements:
{{lineMovements}}

IMPORTANT: Respond ONLY with a JSON object in the exact format shown below. Do not add any additional text or commentary.

\`\`\`json
{
    "significantMoves": [
        {
            "eventName": string,
            "description": string,
            "confidence": number,
            "type": "sharp",
            "details": {
                "betType": string,  // "Spread" or "Total"
                "side": string,     // "home/under" or "away/over"
                "oldLine": number,
                "newLine": number,
                "oldPrice": number,
                "newPrice": number,
                "sharpBooks": string[],  // List of sharp books that moved
                "marketConsensus": number  // Current line at most retail books
            }
        }
    ]
}
\`\`\`
`;

// Update isSignificantMove to handle spreads and totals differently
const isSignificantMove = (oldLine: number, newLine: number, betType: string, side?: string, timestamp?: string): boolean => {
    // Check if movement is within our time window
    if (timestamp) {
        const moveTime = new Date(timestamp);
        const cutoffTime = new Date(Date.now() - MOVEMENT_BASELINE_HOURS * 60 * 60 * 1000);
        if (moveTime < cutoffTime) {
            elizaLogger.debug(`[CBBLinesEvaluator] Skipping old movement from ${moveTime.toISOString()}`);
            return false;
        }
    }

    if (betType === "Spread" && side) {
        return isSignificantSpreadMove(oldLine, newLine, side);
    } else if (betType === "Total") {
        return Math.abs(newLine - oldLine) >= TOTAL_MOVE_THRESHOLD;
    }
    return false;
};

// Define the CBB Lines Provider interface
interface CBBLinesProvider extends Provider {
    name: "cbbLines";
}

// Add helper function for confidence validation
const formatConfidence = (confidence: number): string => {
    // Ensure confidence is a valid number
    if (typeof confidence !== 'number' || isNaN(confidence)) {
        elizaLogger.warn("[CBBLinesEvaluator] Invalid confidence value:", confidence);
        return "N/A";
    }

    // If confidence is already in percentage form (>1), convert to decimal
    if (confidence > 1) {
        confidence = confidence / 100;
    }

    // Clamp confidence between 0 and 1
    confidence = Math.max(0, Math.min(1, confidence));

    // Convert to percentage and round to nearest integer
    const percentage = Math.round(confidence * 100);

    elizaLogger.debug(`[CBBLinesEvaluator] Formatted confidence: ${confidence} -> ${percentage}%`);
    return `${percentage}%`;
};

// Helper function to find books that haven't moved
const findUnmovedBooks = (lines: GameLine[], movedLine: number, betType: number): string[] => {
    const unmovedBooks: string[] = [];
    const significantDiff = 0.5; // Threshold for considering a line "different"

    // Group lines by sportsbook to get latest from each
    const bookLines = new Map<number, GameLine>();
    lines.forEach(line => {
        if (line.betTypeId === betType) {
            bookLines.set(line.sportsbookId || 0, line);
        }
    });

    // Check each major book
    MAJOR_SPORTSBOOKS.forEach(bookId => {
        const bookLine = bookLines.get(bookId);
        if (bookLine && Math.abs((bookLine.points || 0) - movedLine) >= significantDiff) {
            const bookName = SPORTSBOOK_NAMES[bookId];
            if (bookName) {
                // Format based on bet type
                const lineDisplay = betType === 2 ? // Spread
                    `${bookLine.points > 0 ? "+" : ""}${bookLine.points}` :
                    `${bookLine.points}`;
                unmovedBooks.push(`${bookName} (${lineDisplay})`);
            }
        }
    });

    return unmovedBooks;
};

// Add helper to check if movement is from sharp books
const isSharpMovement = (movements: any[]): boolean => {
    const sharpMoves = new Set();
    const recentTime = new Date(Date.now() - STEAM_WINDOW_MINUTES * 60 * 1000);

    // Add debug logging
    elizaLogger.debug("[CBBLinesEvaluator] Analyzing sharp movements:");
    elizaLogger.debug(`[CBBLinesEvaluator] Window start: ${recentTime.toISOString()}`);

    // Group recent movements by sportsbook
    movements.forEach(move => {
        const timestamp = new Date(move.timestamp);
        if (timestamp >= recentTime) {
            const bookId = Object.entries(SPORTSBOOK_NAMES)
                .find(([_, name]) => name === move.sportsbook)?.[0];
            if (bookId && SHARP_BOOKS.has(Number(bookId))) {
                sharpMoves.add(Number(bookId));
                elizaLogger.debug(`[CBBLinesEvaluator] Sharp move found: ${move.sportsbook} at ${timestamp.toISOString()}`);
            }
        }
    });

    elizaLogger.debug(`[CBBLinesEvaluator] Total sharp books moved: ${sharpMoves.size}`);
    return sharpMoves.size >= MIN_SHARP_BOOKS_REQUIRED;
};

// Add helper function to generate persona comment
const getPersonaComment = (move: any): string => {
    const confidence = typeof move.confidence === 'number' ? move.confidence : 0.5;
    const diff = Math.abs(move.details.newLine - move.details.marketConsensus);

    if (confidence > 0.8) {
        if (diff >= 2) {
            return "This is a STRONG move. Market will likely follow. 👀";
        }
        return "Sharp money coming in hot! 🔥";
    } else if (confidence > 0.6) {
        return "Interesting sharp action here. Worth watching. 👀";
    }
    return "Sharp books making a move. 🎯";
};

// Update formatTweetContent to include side information for spreads
const formatTweetContent = (move: any): string => {
    const betTypeEmoji = move.details.betType === "Spread" ? "📈" : "📊";
    let tweet = `${betTypeEmoji} ${move.eventName}\n\n`;

    // Add sharp books that moved
    if (move.details.betType === "Spread") {
        const side = move.details.side === "home/under" ? "Home" : "Away";
        tweet += `${side} team spread moving to ${move.details.newLine}:\n`;
    } else {
        tweet += `Sharp books moving to ${move.details.newLine}:\n`;
    }

    move.details.sharpBooks.forEach(book => {
        tweet += `• ${book}\n`;
    });

    // Add market consensus
    tweet += `\nMarket consensus: ${move.details.marketConsensus}\n\n`;

    // Add persona comment
    tweet += getPersonaComment(move);

    // Truncate if needed (Twitter limit is 280 chars)
    if (tweet.length > 280) {
        tweet = tweet.slice(0, 277) + "...";
    }

    return tweet;
};

// Add function to send tweet
const sendTweet = async (runtime: IAgentRuntime, content: string): Promise<boolean> => {
    try {
        const twitterClient = runtime.clients.twitter?.client;
        if (!twitterClient) {
            elizaLogger.error("[CBBLinesEvaluator] Twitter client not found");
            return false;
        }

        const result = await twitterClient.requestQueue.add(
            async () => await twitterClient.twitterClient.sendTweet(content)
        );

        const body = await result.json();
        if (!body?.data?.create_tweet?.tweet_results?.result) {
            elizaLogger.error("[CBBLinesEvaluator] Error sending tweet:", body);
            return false;
        }

        elizaLogger.info("[CBBLinesEvaluator] Tweet sent successfully");
        return true;
    } catch (error) {
        elizaLogger.error("[CBBLinesEvaluator] Error sending tweet:", error);
        return false;
    }
};

// Add interface for line movement data
interface LineMovementData {
    points: number;
    odds: number;
    timestamp: string;
    sportsbookId: number;
}

// Add interface for bet type data
interface BetTypeData {
    lineMovements: LineMovementData[];
}

// Add interface for game history data
interface GameHistoryData {
    eventName: string;
    homeTeam: string;
    awayTeam: string;
    betTypes: {
        [betTypeId: string]: BetTypeData;
    };
}

// Add interface for game history cache
interface GameHistoryCache {
    [eventId: string]: GameHistoryData;
}

// Declare the cache with its type
declare const gameHistoryCache: GameHistoryCache;

async function handler(runtime: IAgentRuntime, message: Memory, state?: State) {
    try {
        elizaLogger.info("[CBBLinesEvaluator] 🔄 Starting line movement check...");
        elizaLogger.info(`[CBBLinesEvaluator] Current time: ${new Date().toLocaleTimeString()}`);

        // Get line movements from our CBB lines provider
        const provider = runtime.providers.find(p => (p as CBBLinesProvider).name === "cbbLines");
        if (!provider) {
            elizaLogger.error("[CBBLinesEvaluator] ❌ CBB Lines provider not found");
            return null;
        }
        elizaLogger.info("[CBBLinesEvaluator] ✓ Found CBB Lines provider");

        const lineMovements = await provider.get(runtime, {
            ...message,
            content: {
                text: "CHECK_MOVEMENTS",  // Special identifier for evaluator checks
                source: "evaluator"
            }
        }, state);

        elizaLogger.info(`[CBBLinesEvaluator] ✓ Retrieved line data, analyzing movements...`);
        // Parse the line movements from the provider response
        const movements = lineMovements.split('\n').reduce((acc, line) => {
            const match = line.match(/^(.*?) - (.*?) moved (.*?) from (.*?) to (.*?)$/);
            if (match) {
                const [_, eventName, betType, side, oldLine, newLine] = match;
                if (!acc[eventName]) {
                    acc[eventName] = {};
                }
                if (!acc[eventName][betType]) {
                    acc[eventName][betType] = [];
                }
                acc[eventName][betType].push({
                    oldLine,
                    newLine,
                    timestamp: new Date().toISOString() // Use current time as we're processing current movements
                });
            }
            return acc;
        }, {});

        // Log the parsed movements
        Object.entries(movements).forEach(([eventName, betTypes]) => {
            elizaLogger.info(`[CBBLinesEvaluator] Found game: ${eventName}`);
            Object.entries(betTypes).forEach(([betType, moves]) => {
                elizaLogger.info(`[CBBLinesEvaluator] Bet type ${betType}:`);
                moves.forEach(move => {
                    elizaLogger.info(`[CBBLinesEvaluator] - ${move.oldLine} → ${move.newLine} (${new Date(move.timestamp).toLocaleTimeString()})`);
                });
            });
        });

        // Log the count of movements
        elizaLogger.info(`[CBBLinesEvaluator] ✓ Retrieved ${lineMovements?.split('\n').length || 0} line movements`);

        if (!lineMovements) {
            elizaLogger.info("[CBBLinesEvaluator] ℹ️ No line movements returned from provider");
            return null;
        }

        // Format context for analysis
        const context = composeContext({
            template: lineMovementsTemplate,
            state: state ? {
                ...state,
                lineMovements
            } : {
                bio: "",
                lore: "",
                messageDirections: "",
                postDirections: "",
                actors: "",
                recentMessages: "",
                recentMessagesData: [],
                roomId: message.roomId,
                lineMovements
            }
        });
        elizaLogger.info("[CBBLinesEvaluator] ✓ Analysis context prepared");

        // Generate analysis using AI
        elizaLogger.info("[CBBLinesEvaluator] 🤖 Starting movement analysis...");
        const analysis = await generateText({
            runtime,
            context,
            modelClass: ModelClass.LARGE
        });
        elizaLogger.info("[CBBLinesEvaluator] ✓ Analysis completed");

        // Parse the analysis
        let result;
        try {
            result = JSON.parse(analysis);
            elizaLogger.info(`[CBBLinesEvaluator] 📊 Analysis summary:
- Total movements analyzed: ${lineMovements.split('\n').length}
- Significant moves found: ${result.significantMoves?.length || 0}
- Current thresholds: ${LINE_MOVE_THRESHOLD} points, ${PRICE_MOVE_THRESHOLD} cents
- Time window: ${STEAM_WINDOW_MINUTES} minutes`);

            if (result.significantMoves?.length > 0) {
                elizaLogger.info(`[CBBLinesEvaluator] 🎯 Found ${result.significantMoves.length} significant moves:`);
                result.significantMoves.forEach(move => {
                    elizaLogger.info(`[CBBLinesEvaluator]
    Game: ${move.eventName}
    Type: ${move.type.toUpperCase()}
    Move: ${move.details.sportsbook} ${move.details.oldLine} → ${move.details.newLine}
    ${move.details.followedBy?.length ? `Followed by: ${move.details.followedBy.join(", ")}` : ""}`);
                });
            } else {
                elizaLogger.info("[CBBLinesEvaluator] 😴 No significant moves found in current check");
            }
        } catch (error) {
            elizaLogger.error("[CBBLinesEvaluator] ❌ Failed to parse analysis");
            elizaLogger.error(`[CBBLinesEvaluator] Raw analysis output: ${analysis}`);
            return null;
        }

        // If we have significant moves, format a Discord message
        if (result.significantMoves && result.significantMoves.length > 0) {
            let discordMessage = "🏀 **Sharp Book Line Movements** 📊\n\n";
            let hasNewMoves = false;

            for (const move of result.significantMoves) {
                // Add validation logging
                elizaLogger.info(`[CBBLinesEvaluator] Validating movement for ${move.eventName}:`);
                elizaLogger.info(`[CBBLinesEvaluator] - Bet type: ${move.details.betType}`);
                elizaLogger.info(`[CBBLinesEvaluator] - Old line: ${move.details.oldLine}`);
                elizaLogger.info(`[CBBLinesEvaluator] - New line: ${move.details.newLine}`);
                elizaLogger.info(`[CBBLinesEvaluator] - Sharp books: ${move.details.sharpBooks.join(", ")}`);

                // Validate sharp books requirement
                if (move.details.sharpBooks.length < MIN_SHARP_BOOKS_REQUIRED) {
                    elizaLogger.warn(`[CBBLinesEvaluator] Skipping alert - insufficient sharp books: ${move.details.sharpBooks.length}`);
                    continue;
                }

                // Skip if this movement was already alerted
                if (wasMovementAlerted(move)) {
                    elizaLogger.info("[CBBLinesEvaluator] Movement already alerted, skipping");
                    continue;
                }

                hasNewMoves = true;
                discordMessage += `🔪 **${move.eventName}**\n`;
                discordMessage += `${move.description}\n`;
                discordMessage += `Confidence: ${formatConfidence(move.confidence)}\n`;

                // Add bet type to the alert
                const betTypeEmoji = move.details.betType === "Spread" ? "📈" : "📊";
                discordMessage += `${betTypeEmoji} ${move.details.betType}\n`;

                discordMessage += `Sharp books moving to ${move.details.newLine}:\n`;
                move.details.sharpBooks.forEach(book => {
                    discordMessage += `• ${book}: ${move.details.oldLine} → ${move.details.newLine}\n`;
                });
                discordMessage += `\nMarket consensus: ${move.details.marketConsensus}\n`;

                // Get the provider to check current lines
                const provider = runtime.providers.find(p => (p as CBBLinesProvider).name === "cbbLines");
                if (provider) {
                    try {
                        // Get current lines for this game
                        const currentLines = await provider.get(runtime, {
                            ...message,
                            content: {
                                text: `${move.eventName} spread`,
                                source: "user"
                            }
                        });

                        // Extract lines from the formatted response
                        const lines: GameLine[] = [];
                        const responseLines = currentLines.split('\n');
                        let currentGame: Partial<GameLine> = {};

                        responseLines.forEach(line => {
                            // Parse sportsbook lines
                            const bookMatch = line.match(/^\s+(\w+):\s+([+-]?\d+\.?\d*)\s+\(([+-]?\d+)\)/);
                            if (bookMatch) {
                                const [_, sportsbook, points, odds] = bookMatch;
                                const sportsbookId = Object.entries(SPORTSBOOK_NAMES)
                                    .find(([_, name]) => name === sportsbook)?.[0];

                                if (sportsbookId) {
                                    lines.push({
                                        ...currentGame,
                                        sportsbookId: parseInt(sportsbookId),
                                        points: parseFloat(points),
                                        odds: parseInt(odds),
                                        betTypeId: 2  // Spread
                                    } as GameLine);
                                }
                            }
                            // Capture game name
                            else if (line.includes('@')) {
                                const teams = line.trim().split(' @ ');
                                if (teams.length === 2) {
                                    currentGame = {
                                        eventName: line.trim(),
                                        awayTeam: teams[0],
                                        homeTeam: teams[1]
                                    };
                                }
                            }
                        });

                        const unmovedBooks = findUnmovedBooks(lines, move.details.newLine,
                            move.details.betType === "Spread" ? 2 :
                            move.details.betType === "Total" ? 3 : 2);
                        if (unmovedBooks.length > 0) {
                            discordMessage += `\n🎯 **Potential Opportunity**\nStill available at old line:\n`;
                            unmovedBooks.forEach(book => {
                                discordMessage += `• ${book}\n`;
                            });
                        }
                    } catch (error) {
                        elizaLogger.error("[CBBLinesEvaluator] Error checking unmoved books:", error);
                    }
                }

                discordMessage += '\n\n';

                // Format and send tweet for this movement
                const tweetContent = formatTweetContent(move);
                await sendTweet(runtime, tweetContent);

                // Record this movement as alerted
                recordMovement(move);
            }

            // Only send message if there are new moves
            if (hasNewMoves) {
                try {
                    // Get Discord client from runtime
                    const discordClient = runtime.clients.discord?.client;
                    if (!discordClient) {
                        elizaLogger.error("[CBBLinesEvaluator] ❌ Discord client not found");
                        return null;
                    }

                    // Get the channel
                    const channel = await discordClient.channels.fetch(TARGET_CHANNEL.id);
                    if (!channel || !channel.isTextBased()) {
                        elizaLogger.error("[CBBLinesEvaluator] ❌ Target channel not found or not a text channel");
                        return null;
                    }

                    // Send the message
                    const sentMessage = await channel.send(discordMessage);
                    elizaLogger.info(`[CBBLinesEvaluator] ✅ Line movements sent to ${TARGET_CHANNEL.name} channel`);

                    // Create memory of the sent message
                    const memory: Memory = {
                        id: stringToUuid(sentMessage.id + "-" + runtime.agentId),
                        content: {
                            text: discordMessage,
                            source: "discord",
                            url: sentMessage.url
                        },
                        roomId: stringToUuid(`${TARGET_CHANNEL.id}-${runtime.agentId}`),
                        userId: runtime.agentId,
                        agentId: runtime.agentId,
                        createdAt: sentMessage.createdTimestamp
                    };

                    await runtime.messageManager.createMemory(memory);
                } catch (error) {
                    elizaLogger.error("[CBBLinesEvaluator] ❌ Failed to send message:", error);
                }
            }
        }

        return result;
    } catch (error) {
        elizaLogger.error("[CBBLinesEvaluator] ❌ Error in handler:", error);
        return null;
    }
}

// Add automated polling setup
const startAutomatedPolling = (runtime: IAgentRuntime) => {
    const CHECK_INTERVAL = CHECK_INTERVAL_MINUTES * 60 * 1000;

    setInterval(async () => {
        elizaLogger.info("[CBBLinesEvaluator] Running automated check...");
        const dummyMessage: Memory = {
            content: {
                text: "CHECK_MOVEMENTS",
                source: "evaluator"
            },
            roomId: stringToUuid(`automated-${runtime.agentId}`),
            userId: runtime.agentId,
            agentId: runtime.agentId,
            createdAt: Date.now()
        };

        await handler(runtime, dummyMessage);
    }, CHECK_INTERVAL);

    elizaLogger.info(`[CBBLinesEvaluator] Automated polling started (every ${CHECK_INTERVAL_MINUTES} minutes)`);
};

export const lineMovementsEvaluator: Evaluator = {
    name: "CHECK_LINE_MOVEMENTS",
    alwaysRun: true,
    similes: [
        "CHECK_LINES",
        "MONITOR_LINES",
        "TRACK_MOVEMENTS",
        "WATCH_LINES"
    ],
    description: "Monitor CBB lines for significant movements across major sportsbooks",
    validate: async (runtime: IAgentRuntime, message: Memory): Promise<boolean> => {
        // Start automated polling when evaluator is first initialized
        if (lastGlobalCheck === 0) {
            startAutomatedPolling(runtime);
            lastGlobalCheck = Date.now();
        }

        // Only validate true for manual checks or automated ones with source "evaluator"
        if (message.content?.source === "evaluator") {
            return true;
        }

        const now = Date.now();
        const timeSinceLastCheck = now - lastGlobalCheck;
        const timeToNextCheck = (CHECK_INTERVAL_MINUTES * 60 * 1000) - timeSinceLastCheck;

        elizaLogger.info(`[CBBLinesEvaluator] ⏲️ Check cycle status:
- Last check: ${new Date(lastGlobalCheck).toLocaleTimeString()}
- Time since last: ${Math.round(timeSinceLastCheck/1000)}s
- Next check in: ${Math.round(timeToNextCheck/1000)}s`);

        return false;  // Don't run for regular messages
    },
    handler,
    examples: [
        {
            context: `Recent Line Movements:
Kansas @ Kentucky
- DraftKings moved spread from -3.5 to -5 (15 minutes ago)
- FanDuel followed from -3.5 to -5 (12 minutes ago)
- Pinnacle still at -3.5`,
            messages: [
                {
                    user: "system",
                    content: { text: "Checking line movements" }
                }
            ],
            outcome: `{
                "significantMoves": [
                    {
                        "eventName": "Kansas @ Kentucky",
                        "description": "Steam move detected on spread",
                        "confidence": 0.85,
                        "type": "steam",
                        "details": {
                            "oldLine": -3.5,
                            "newLine": -5,
                            "oldPrice": -110,
                            "newPrice": -110,
                            "sportsbook": "DraftKings, FanDuel"
                        }
                    }
                ]
            }`
        }
    ]
};