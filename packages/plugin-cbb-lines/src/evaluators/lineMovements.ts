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

const MAJOR_SPORTSBOOKS = new Set([1, 2, 7]); // DraftKings, FanDuel, Pinnacle
const SHARP_BOOKS = new Set([6, 7, 8]); // Circa, Pinnacle, Bookmaker
const CHECK_INTERVAL_MINUTES = 0.5; // Change to 30 seconds for testing
const LINE_MOVE_THRESHOLD = 0.5;
const PRICE_MOVE_THRESHOLD = 5;
const STEAM_WINDOW_MINUTES = 3; // Look for steam moves within 3 minutes
const VALID_BET_TYPES = new Set([2, 3]); // Only analyze spreads and totals

// Store target channel info
const TARGET_CHANNEL = {
    id: process.env.LINE_MOVEMENTS_CHANNEL_ID || "1316443397376184330",
    name: "line-movements"
};

// Track already alerted movements to prevent duplicates
interface AlertedMovement {
    eventName: string;
    betType: string;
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

    return alertedMovements.some(alerted =>
        alerted.eventName === move.eventName &&
        alerted.betType === move.details.betType &&
        alerted.oldLine === move.details.oldLine &&
        alerted.newLine === move.details.newLine
    );
};

// Helper function to record an alerted movement
const recordMovement = (move: any) => {
    alertedMovements.push({
        eventName: move.eventName,
        betType: move.details.betType,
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

const lineMovementsTemplate = `
TASK: Analyze line movements and identify significant changes, focusing on steam moves.

# INSTRUCTIONS
- Review the line movements from major sportsbooks
- Look for steam moves where:
  * Multiple books move the same direction within ${STEAM_WINDOW_MINUTES} minutes
  * Sharp books (Pinnacle, Circa, Bookmaker) lead the moves
  * Market books follow quickly
- Identify moves of ${LINE_MOVE_THRESHOLD} points or more for spreads/totals
- Identify price changes of ${PRICE_MOVE_THRESHOLD} cents or more
- Focus on sharp vs. market divergences
- Note any steam moves (multiple books moving same direction)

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
            "type": "steam" | "sharp" | "market",
            "details": {
                "oldLine": number,
                "newLine": number,
                "oldPrice": number,
                "newPrice": number,
                "sportsbook": string,
                "followedBy": string[]  // List of books that followed the move
            }
        }
    ]
}
\`\`\`
`;

// Define the CBB Lines Provider interface
interface CBBLinesProvider extends Provider {
    name: "cbbLines";
}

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
            let discordMessage = "🏀 **Major CBB Line Movements** 📊\n\n";
            let hasNewMoves = false;

            for (const move of result.significantMoves) {
                // Skip if this movement was already alerted
                if (wasMovementAlerted(move)) {
                    continue;
                }

                hasNewMoves = true;
                const emoji = move.type === 'steam' ? '🌊' : move.type === 'sharp' ? '🔪' : '📈';
                discordMessage += `${emoji} **${move.eventName}**\n`;
                discordMessage += `${move.description}\n`;
                discordMessage += `Confidence: ${Math.round(move.confidence * 100)}%\n`;
                discordMessage += `${move.details.sportsbook}: ${move.details.oldLine} → ${move.details.newLine}`;
                if (move.details.oldPrice !== move.details.newPrice) {
                    discordMessage += ` (${move.details.oldPrice} → ${move.details.newPrice})\n`;
                }
                if (move.type === 'steam' && move.details.followedBy?.length > 0) {
                    discordMessage += `\nFollowed by: ${move.details.followedBy.join(", ")}\n`;
                }
                discordMessage += '\n\n';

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