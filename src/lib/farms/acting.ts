// Safe for the browser: which farm the screen's next request is for.

/**
 * The farm the person is working on right now, while every farm is in view: the farm of the row,
 * record or form they last touched (see OnFarm). Requests to the API name it (FARM_HEADER), so a
 * log on the second farm's batch goes to the second farm. Null when nothing on screen is one
 * farm's: the request then follows the switcher.
 */
let acting: string | null = null;

export const actingFarm = () => acting;

export function setActingFarm(farmId: string | null) {
  acting = farmId;
}
