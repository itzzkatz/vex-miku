import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";

const TacticalCall = defineComponent({
  name: "TacticalCall",
  description:
    "A concise next-play instruction. Use priority now for the immediate call, next for the following beat, or hold for a defensive or post-plant hold.",
  props: z.object({
    priority: z.enum(["now", "next", "hold"]),
    title: z.string(),
    instruction: z.string(),
    reason: z.string(),
  }),
  component: ({ props }) => (
    <article className={`gen-item gen-call gen-call--${props.priority}`}>
      <div className="gen-item__topline">
        <span className={`priority-tag priority-tag--${props.priority}`}>{props.priority}</span>
        <span className="gen-item__kind">Next play</span>
      </div>
      <h3>{props.title}</h3>
      <p className="gen-item__action">{props.instruction}</p>
      <p className="gen-item__reason">{props.reason}</p>
    </article>
  ),
});

const UtilityTiming = defineComponent({
  name: "UtilityTiming",
  description:
    "A single ability-use window grounded in the visible HUD or the player's written context. State when to use it and what cue should trigger it; say unknown when the ability is not confirmed ready.",
  props: z.object({
    ability: z.string(),
    timing: z.string(),
    trigger: z.string(),
  }),
  component: ({ props }) => (
    <article className="gen-item gen-utility">
      <div className="gen-item__topline">
        <span className="gen-item__kind">Utility timing</span>
        <span className="gen-item__mark">↗</span>
      </div>
      <h3>{props.ability}</h3>
      <p className="gen-item__action">{props.timing}</p>
      <p className="gen-item__reason">Cue: {props.trigger}</p>
    </article>
  ),
});

const DeathRead = defineComponent({
  name: "DeathRead",
  description:
    "A teammate-death read using only a visible kill feed or minimap marker. Clearly separate the observed area from a likely enemy angle, label confidence, and give a safe response.",
  props: z.object({
    area: z.string(),
    likelyAngle: z.string(),
    confidence: z.enum(["confirmed", "likely", "unclear"]),
    response: z.string(),
  }),
  component: ({ props }) => (
    <article className="gen-item gen-death">
      <div className="gen-item__topline">
        <span className="gen-item__kind">Teammate down</span>
        <span className={`confidence-tag confidence-tag--${props.confidence}`}>{props.confidence}</span>
      </div>
      <h3>{props.area}</h3>
      <p className="gen-item__reason">Likely angle: {props.likelyAngle}</p>
      <p className="gen-item__action">{props.response}</p>
    </article>
  ),
});

const ProPattern = defineComponent({
  name: "ProPattern",
  description:
    "A general high-level pattern commonly used in professional Valorant: for example defaulting for map control, trading contact, layering utility, or setting a post-plant crossfire. Never invent a team, player, tournament, or match citation.",
  props: z.object({
    pattern: z.string(),
    adaptation: z.string(),
    watchFor: z.string(),
  }),
  component: ({ props }) => (
    <article className="gen-item gen-pro-pattern">
      <div className="gen-item__topline">
        <span className="gen-item__kind">Pro-play pattern</span>
        <span className="gen-item__mark">✳</span>
      </div>
      <h3>{props.pattern}</h3>
      <p className="gen-item__action">{props.adaptation}</p>
      <p className="gen-item__reason">Watch for: {props.watchFor}</p>
    </article>
  ),
});

const CoachBrief = defineComponent({
  name: "CoachBrief",
  description:
    "The complete round-coaching response. Start with a one-line call and a brief read of the visible state, then show two to four useful coaching blocks.",
  props: z.object({
    headline: z.string(),
    roundRead: z.string(),
    confidence: z.enum(["high", "medium", "low"]),
    items: z.array(z.union([TacticalCall.ref, UtilityTiming.ref, DeathRead.ref, ProPattern.ref])),
  }),
  component: ({ props, renderNode }) => (
    <section className="gen-brief">
      <div className="gen-brief__heading">
        <div>
          <p className="gen-brief__eyebrow">Round read</p>
          <h2>{props.headline}</h2>
          <p className="gen-brief__summary">{props.roundRead}</p>
        </div>
        <span className={`confidence-tag confidence-tag--${props.confidence}`}>
          {props.confidence} read
        </span>
      </div>
      <div className="gen-brief__items">{renderNode(props.items)}</div>
    </section>
  ),
});

export const coachLibrary = createLibrary({
  id: "valorant-round-coach",
  root: "CoachBrief",
  components: [CoachBrief, TacticalCall, UtilityTiming, DeathRead, ProPattern],
});
