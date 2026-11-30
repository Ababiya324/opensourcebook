import { readSceneList } from "./scenes";

/** A planned scene list to read: a numbered list of scenes in the reading font, or its paragraphs when it is not a list. */
export function SceneList({ text }: { text: string }) {
  const view = readSceneList(text);
  if (view.kind === "text") {
    return (
      <div className="plp-scenes">
        {view.paragraphs.map((p, k) => (
          <p key={k}>{p}</p>
        ))}
      </div>
    );
  }
  return (
    <div className="plp-scenes">
      {view.lead && <p className="plp-scenes-lead">{view.lead}</p>}
      <ol>
        {view.scenes.map((s, k) => (
          <li key={k}>
            <span className="plp-scene-n" aria-hidden="true">
              {k + 1}
            </span>
            <span className="plp-scene-tx">
              {s.name && <b>{s.name}</b>}
              <span>{s.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
