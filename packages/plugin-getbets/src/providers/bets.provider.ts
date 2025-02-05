import { Provider, IAgentRuntime, Memory, State } from "@elizaos/core";
import { pool } from "../db";

interface BetItem {
    condition_id: string;
    outcome: string;
    price: number;
    amount: number;
    date_created: Date;
}

export const betProvider: Provider = {
    get: async (
        runtime: IAgentRuntime,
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

            const query = `
                SELECT condition_id, outcome, price, amount, date_created
                FROM dailybetdata
                WHERE executed = true
                AND date_created::date = CURRENT_DATE
                ORDER BY amount DESC
                LIMIT 10
            `;

            const result = await pool.query(query, [runtime.agentId]);
            const bets: BetItem[] = result.rows;

            if (bets.length === 0) {
                return "No bets placed in the last 24 hours.";
            }

            return bets
                .map(
                    (bet) => `
            💰 ${bet.outcome}
            Price: ${(bet.price * 100).toFixed(2)}%
            Amount: $${Number(bet.amount).toFixed(2)}
            ID: ${bet.condition_id.slice(0, 8)}...
            `
                )
                .join("\n\n");
        } catch (error) {
            console.error("Error in bets provider:", error);
            return "Unable to fetch betting history right now.";
        }
    },
};
