type Fix = { latitude: number; longitude: number; accuracy: number; timestamp: number }
export type DriverMileage = { rideId: string; last: Fix; km: number; complete: boolean }

export function driverDistanceKm(a: Pick<Fix, "latitude" | "longitude">, b: Pick<Fix, "latitude" | "longitude">): number {
 const radians = Math.PI / 180
 const dLat = (a.latitude - b.latitude) * radians, dLon = (a.longitude - b.longitude) * radians
 const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(dLon / 2) ** 2
 return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))))
}

function validFix(fix: Fix): boolean {
 return Number.isFinite(fix.latitude) && Math.abs(fix.latitude) <= 90
  && Number.isFinite(fix.longitude) && Math.abs(fix.longitude) <= 180
  && Number.isFinite(fix.accuracy) && fix.accuracy >= 0 && fix.accuracy <= 100
  && Number.isFinite(fix.timestamp)
}

export function startDriverMileage(rideId: string, last: Fix): DriverMileage {
 return { rideId, last, km: 0, complete: validFix(last) }
}

export function addDriverFix(track: DriverMileage, next: Fix): DriverMileage {
 if (!track.complete || next.timestamp <= track.last.timestamp) return track
 if (!validFix(next)) return { ...track, complete: false }
 const km = driverDistanceKm(track.last, next)
 if (km >= 2 || next.timestamp - track.last.timestamp > 60_000) return { ...track, complete: false }
 return { ...track, last: next, km: track.km + km }
}

export function measuredDriverKm(track: DriverMileage | null, rideId: string): number | undefined {
 return track?.rideId === rideId && track.complete && track.km > 0.1
  ? Math.round(track.km * 100) / 100 : undefined
}
