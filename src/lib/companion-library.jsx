import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";

export function ReactionBubble({ reaction }) {
  return <p className="vex-reaction">{reaction}</p>;
}

const EnemySpot = defineComponent({
  name: "EnemySpot",
  description: "One spotted enemy from the minimap: the agent name if the red minimap icon is clearly readable, and an approximate map location.",
  props: z.object({ agent: z.string(), location: z.string() }),
  component: ({ props }) => (
    <div className="vex-spot-row">
      <span className="vex-spot-agent">{props.agent}</span>
      <span className="vex-spot-location">{props.location}</span>
    </div>
  ),
});

const EnemySpots = defineComponent({
  name: "EnemySpots",
  description: "A minimap spot alert popup for the floating overlay. Lists spotted enemies and a short playful callout.",
  props: z.object({
    items: z.array(EnemySpot.ref),
    callout: z.string(),
  }),
  component: ({ props, renderNode }) => (
    <aside className="vex-spot-pop" role="alert">
      <span className="vex-spot-kicker">Vex’s call</span>
      <div className="vex-spot-list">{renderNode(props.items)}</div>
      <p className="vex-spot-callout">{props.callout}</p>
    </aside>
  ),
});

const VexReply = defineComponent({
  name: "VexReply",
  description: "A short reply from Vex, an adult gaming companion, for a small floating overlay. Plain text only, one or two short sentences.",
  props: z.object({ reaction: z.string() }),
  component: ({ props }) => <ReactionBubble reaction={props.reaction} />,
});

const VexCall = defineComponent({
  name: "VexCall",
  description: "Vex’s reaction to a HUD moment paired with a short, playful tactical call for the next fight or round.",
  props: z.object({ reaction: z.string(), call: z.string() }),
  component: ({ props }) => (
    <>
      <ReactionBubble reaction={props.reaction} />
      <div className="vex-call">
        <span>Vex’s call</span>
        <p className="vex-reaction" aria-label={props.call}>{props.call}</p>
      </div>
    </>
  ),
});

export const companionLibrary = createLibrary({
  id: "vex-overlay-companion",
  root: "VexReply",
  components: [VexReply, EnemySpots, EnemySpot, VexCall],
});
