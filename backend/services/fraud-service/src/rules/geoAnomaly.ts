import redis from "../redis";
import geoip from 'geoip-lite'
import net from "net";

const GEO_TTL_SEC = 60 * 60 * 24 * 90

const COUNTRY_CHANGE_SCORE = 30;



function calculateDistance(
   lat1: number,
   lon1: number,
   lat2: number,
   lon2: number
): number {


   const toRadians = (degrees: number) => degrees * Math.PI / 180;

   lat1 = toRadians(lat1);
   lon1 = toRadians(lon1);
   lat2 = toRadians(lat2);
   lon2 = toRadians(lon2);

   const dlat = lat2 - lat1;
   const dlon = lon2 - lon1;

   const a =
      Math.sin(dlat / 2) ** 2 +
      Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(dlon / 2) ** 2;

   const c = 2 * Math.atan2(
      Math.sqrt(a),
      Math.sqrt(1 - a)
   );

   const earthRadius = 6371;

   return earthRadius * c;
}

function calculateTimeElapsed(
   previousTimestamp: string,
   currentTimestamp: string
): number {

   const previous = new Date(previousTimestamp).getTime();
   const current = new Date(currentTimestamp).getTime();

   const differenceInMilliseconds = current - previous;


   return differenceInMilliseconds / (1000 * 60 * 60);
}


export default async function geoAnomalyRule(
   userId: string,
   country: string,
   ip: string
): Promise<number> {

   if (
      !userId ||
      typeof userId !== "string" ||
      !ip ||
      typeof ip !== "string" ||
      net.isIP(ip) === 0
   ) {
      return 0;
   }

   const hours = calculateTimeElapsed(
      previous.lat
   )
   const loc = geoip.lookup(ip);

   if (!loc || !loc.country) return 0;



   const ipCountry = loc.country.toUpperCase()

   const key = `geo:v1:${userId}`;


   try {

      const previousCountry = await redis.get(key);

      if (!previousCountry) {
         await redis.set(key, ipCountry, "EX", GEO_TTL_SEC);
         return 0;
      }

      if (previousCountry === ipCountry) {
         await redis.expire(key, GEO_TTL_SEC);
         return 0;
      }

      return COUNTRY_CHANGE_SCORE;
   } catch (error) {
      console.error("Geo anomaly detection failed:", error);

      return 0;
   }
}