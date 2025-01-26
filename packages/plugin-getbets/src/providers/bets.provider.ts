import { Provider, IAgentRuntime, Memory, State } from "@elizaos/core";
import pkg from "pg";
const { Pool } = pkg;
interface BetItem {
    condition_id: string;
    outcome: string;
    price: number;
    amount: number;
    date_created: Date;
}

const pool = new Pool({
    connectionString:
        "postgresql://neondb_owner:JRPmb0YeDj1n@ep-soft-sun-a5c7o9gz-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require",
});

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

            const query = `
                SELECT condition_id, outcome, price, amount, date_created
                FROM dailybetdata
                WHERE executed = false
                AND date_created >= NOW() - INTERVAL '24 hours'
                ORDER BY amount DESC
                LIMIT 5
            `;

            const result = await pool.query(query);
            const bets: BetItem[] = result.rows;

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
            return "Unable to fetch betting opportunities right now.";
        }
    },
};
