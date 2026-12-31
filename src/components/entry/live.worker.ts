import { startLive, type LiveOrder } from "./live";

/** A linha separada da entrada: recebe os canvas uma vez e daí só ordens. */
const obey = startLive(news => postMessage(news));
self.onmessage = ({ data }: MessageEvent<LiveOrder>) => obey(data);
