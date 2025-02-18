import { getGameLinesData } from './index';
import * as dotenv from 'dotenv';
dotenv.config();

async function test() {
    console.log('Testing getGameLinesData...');
    await getGameLinesData();
}

test().catch(console.error);