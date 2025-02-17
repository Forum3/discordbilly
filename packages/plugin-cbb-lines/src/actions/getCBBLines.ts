import { Action, ActionExample, IAgentRuntime, Memory, State } from "@elizaos/core";

export const getCBBLinesAction: Action = {
    name: "GET_CBB_LINES",
    similes: [
        "FETCH_CBB_LINES",
        "GET_COLLEGE_BASKETBALL_LINES",
        "CHECK_CBB_LINES",
        "SHOW_CBB_LINES",
        "SHOW_COLLEGE_BASKETBALL_LINES",
        "GET_CBB_ODDS",
        "SHOW_CBB_ODDS",
        "CHECK_CBB_ODDS",
        "GET_COLLEGE_BASKETBALL_ODDS",
        "SHOW_COLLEGE_BASKETBALL_ODDS",
        "CHECK_COLLEGE_BASKETBALL_ODDS",
        "GET_CBB_SPREADS",
        "SHOW_CBB_SPREADS",
        "CHECK_CBB_SPREADS",
        "GET_COLLEGE_BASKETBALL_SPREADS",
        "SHOW_COLLEGE_BASKETBALL_SPREADS",
        "CHECK_COLLEGE_BASKETBALL_SPREADS",
        "GET_CBB_MONEYLINES",
        "SHOW_CBB_MONEYLINES",
        "CHECK_CBB_MONEYLINES",
        "GET_COLLEGE_BASKETBALL_MONEYLINES",
        "SHOW_COLLEGE_BASKETBALL_MONEYLINES",
        "CHECK_COLLEGE_BASKETBALL_MONEYLINES",
        "GET_CBB_TOTALS",
        "SHOW_CBB_TOTALS",
        "CHECK_CBB_TOTALS",
        "GET_COLLEGE_BASKETBALL_TOTALS",
        "SHOW_COLLEGE_BASKETBALL_TOTALS",
        "CHECK_COLLEGE_BASKETBALL_TOTALS"
    ],
    description: "Get college basketball game lines (spreads, totals, moneylines) for today's games. You can ask for specific teams, bet types (spread, moneyline, total), and sportsbooks.",
    validate: async (_runtime: IAgentRuntime, message: Memory) => {
        const text = (message.content?.text || "").toLowerCase();
        // Check if the message contains relevant keywords
        const keywords = [
            "basketball", "cbb", "spread", "line", "odds", "moneyline", "ml",
            "total", "over/under", "o/u", "michigan", "duke", "kansas", "kentucky",
            "unc", "tar heels", "spartans", "wolverines", "hoosiers", "buckeyes",
            "fanduel", "draftkings", "fd", "dk", "mgm", "caesars", "czr"
        ];
        return keywords.some(keyword => text.includes(keyword));
    },
    handler: async (runtime: IAgentRuntime, message: Memory, state?: State) => {
        try {
            console.log("[CBBLinesAction] Processing request:", message.content?.text);

            // Find the provider with name "cbbLines"
            const linesProvider = runtime.providers.find((p: any) => p.name === "cbbLines");
            if (!linesProvider) {
                console.error("[CBBLinesAction] Provider not found");
                return {
                    text: "CBB lines provider not found",
                    success: false
                };
            }

            console.log("[CBBLinesAction] Calling provider.get()");
            const lines = await linesProvider.get(runtime, message, state);
            console.log("[CBBLinesAction] Got response from provider");

            // Return only the lines without any action name
            return {
                text: lines,
                success: true
            };
        } catch (error) {
            console.error("[CBBLinesAction] Error in handler:", error);
            return {
                text: "Failed to fetch CBB lines",
                success: false
            };
        }
    },
    examples: [
        [
            {
                user: "user",
                content: {
                    text: "What are the current CBB lines?",
                }
            },
            {
                user: "assistant",
                content: {
                    text: "Here are the current college basketball lines...",
                    action: "GET_CBB_LINES"
                }
            }
        ],
        [
            {
                user: "user",
                content: {
                    text: "Show me the spreads for Duke"
                }
            },
            {
                user: "assistant",
                content: {
                    text: "Here are the current spreads for Duke...",
                    action: "GET_CBB_LINES"
                }
            }
        ],
        [
            {
                user: "user",
                content: {
                    text: "Get Michigan State odds at FanDuel"
                }
            },
            {
                user: "assistant",
                content: {
                    text: "Here are the Michigan State odds at FanDuel...",
                    action: "GET_CBB_LINES"
                }
            }
        ],
        [
            {
                user: "user",
                content: {
                    text: "What's the spread for UNC vs Virginia?"
                }
            },
            {
                user: "assistant",
                content: {
                    text: "Here are the spreads for UNC vs Virginia...",
                    action: "GET_CBB_LINES"
                }
            }
        ],
        [
            {
                user: "user",
                content: {
                    text: "Show me Kansas moneyline"
                }
            },
            {
                user: "assistant",
                content: {
                    text: "Here are the moneyline odds for Kansas...",
                    action: "GET_CBB_LINES"
                }
            }
        ]
    ]
};