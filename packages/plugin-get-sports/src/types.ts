export interface SportsArticle {
    title: string;
    description: string;
    source: string;
    url: string;
    publishedAt: string;
    category: string;
    sport: string;
    summary?: string;
}

export interface SportsResponse {
    articles: SportsArticle[];
    status: string;
    totalResults: number;
}

export interface Player {
    name: string;
    position: string;
    number: string;
    status: string;
}

export interface TeamStats {
    name: string;
    wins: number;
    losses: number;
    rank?: number;
    conference?: string;
    division?: string;
    roster: Player[];
}

export interface GameResult {
    homeTeam: string;
    awayTeam: string;
    homeScore: number;
    awayScore: number;
    status: string;
    date: string;
    league: string;
}
