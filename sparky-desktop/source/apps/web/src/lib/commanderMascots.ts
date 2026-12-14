import circuit from "../assets/commander/circuit.png?inline";
import comet from "../assets/commander/comet.png?inline";
import ember from "../assets/commander/ember.png?inline";
import nova from "../assets/commander/nova.png?inline";
import spark from "../assets/commander/spark.png?inline";
import tide from "../assets/commander/tide.png?inline";

/** These presets use the same supported PNG payload as a custom upload. */
export const COMMANDER_MASCOT_ICONS = [
  { id: "spark", label: "Spark", dataUrl: spark },
  { id: "nova", label: "Nova", dataUrl: nova },
  { id: "circuit", label: "Circuit", dataUrl: circuit },
  { id: "comet", label: "Comet", dataUrl: comet },
  { id: "tide", label: "Tide", dataUrl: tide },
  { id: "ember", label: "Ember", dataUrl: ember },
] as const;
