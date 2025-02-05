import axios from "axios";
import { SportsResponse, GameResult, TeamStats } from "./types";
import { pool } from "./db"; // Assuming you export your pg pool from core

const SPORTS_API_BASE = "https://api.sportsdata.io/v3";
const NEWS_API_BASE = "https://newsapi.org/v2";

export const createSportsService = (
    sportsApiKey: string,
    newsApiKey: string
) => {
    const getSportsNews = async (sport: string): Promise<SportsResponse> => {
        try {
            const response = await axios.get(`${NEWS_API_BASE}/everything`, {
                params: {
                    q: sport,
                    apiKey: newsApiKey,
                    language: "en",
                    sortBy: "publishedAt",
                },
            });

            return {
                articles: response.data.articles.map((article) => ({
                    ...article,
                    sport,
                    summary: article.description, // You might want to add actual summarization logic here
                })),
                status: response.data.status,
                totalResults: response.data.totalResults,
            };
        } catch (error) {
            console.error("Sports News API Error:", error.message);
            throw error;
        }
    };

    const getTeamStats = async (
        team: string,
        sport: string
    ): Promise<TeamStats> => {
        try {
            const query = `
                SELECT ts.*,
                       json_agg(json_build_object(
                           'name', tr.player_name,
                           'position', tr.position,
                           'number', tr.number,
                           'status', tr.status
                       )) as roster
                FROM team_stats ts
                LEFT JOIN team_roster tr ON tr.team_id = ts.id
                WHERE LOWER(ts.team_name) LIKE LOWER($1)
                AND LOWER(ts.sport) = LOWER($2)
                GROUP BY ts.id
                ORDER BY ts.updated_at DESC
                LIMIT 1
            `;

            const result = await pool.query(query, [`%${team}%`, sport]);

            if (result.rows.length === 0) {
                throw new Error(`No stats found for ${team} in ${sport}`);
            }

            const stats = result.rows[0];
            return {
                name: stats.team_name,
                wins: stats.wins,
                losses: stats.losses,
                rank: stats.rank,
                conference: stats.conference,
                division: stats.division,
                roster: stats.roster || [],
            };
        } catch (error) {
            console.error("Team Stats DB Error:", error.message);
            throw error;
        }
    };

    const getLatestScores = async (sport: string): Promise<GameResult[]> => {
        try {
            const response = await axios.get(
                `${SPORTS_API_BASE}/${sport}/scores`,
                {
                    headers: {
                        "Ocp-Apim-Subscription-Key": sportsApiKey,
                    },
                }
            );

            return response.data;
        } catch (error) {
            console.error("Scores API Error:", error.message);
            throw error;
        }
    };

    return { getSportsNews, getLatestScores, getTeamStats };
};
