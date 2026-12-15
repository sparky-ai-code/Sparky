import beacon from "../assets/commander/beacon.png?inline";
import bloom from "../assets/commander/bloom.png?inline";
import circuit from "../assets/commander/circuit.png?inline";
import comet from "../assets/commander/comet.png?inline";
import dune from "../assets/commander/dune.png?inline";
import ember from "../assets/commander/ember.png?inline";
import frost from "../assets/commander/frost.png?inline";
import hush from "../assets/commander/hush.png?inline";
import kite from "../assets/commander/kite.png?inline";
import mallow from "../assets/commander/mallow.png?inline";
import moss from "../assets/commander/moss.png?inline";
import nova from "../assets/commander/nova.png?inline";
import orbit from "../assets/commander/orbit.png?inline";
import prism from "../assets/commander/prism.png?inline";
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
  { id: "bloom", label: "Bloom", dataUrl: bloom },
  { id: "orbit", label: "Orbit", dataUrl: orbit },
  { id: "moss", label: "Moss", dataUrl: moss },
  { id: "prism", label: "Prism", dataUrl: prism },
  { id: "hush", label: "Hush", dataUrl: hush },
  { id: "frost", label: "Frost", dataUrl: frost },
  { id: "mallow", label: "Mallow", dataUrl: mallow },
  { id: "kite", label: "Kite", dataUrl: kite },
  { id: "beacon", label: "Beacon", dataUrl: beacon },
  { id: "dune", label: "Dune", dataUrl: dune },
] as const;
