import { Provider, IAgentRuntime, Memory, State } from "@elizaos/core";

interface BetItem {
    market: string;
    probability: number;
    odds: number;
    expected_value: number;
    timestamp: string;
}

const BETS_API_ENDPOINT = "https://polymarketplayground.onrender.com/get_bets";

export const betProvider: Provider = {
    get: async (
        _runtime: IAgentRuntime,
        message: Memory,
        _state?: State
    ): Promise<string> => {
        try {
            const text = message.content.text.toLowerCase().trim();
            const hasBettingIntent = [
                "bet",
                "odds",
                "wager",
                "prediction",
            ].some((word) => text.includes(word));

            if (!hasBettingIntent) {
                return "";
            }

            const response = await fetch(BETS_API_ENDPOINT, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({}),
            });

            const bets: BetItem[] = await response.json();

            return bets
                .sort((a, b) => b.expected_value - a.expected_value)
                .slice(0, 5)
                .map(
                    (bet) => `
💰 ${bet.market}
Probability: ${(bet.probability * 100).toFixed(2)}%
Odds: ${bet.odds.toFixed(2)}
EV: ${(bet.expected_value * 100).toFixed(2)}%
`
                )
                .join("\n\n");
        } catch (error) {
            console.error("Error in bets provider:", error);
            return "Unable to fetch betting opportunities right now.";
        }
    },
};
