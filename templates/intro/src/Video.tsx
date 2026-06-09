import { Composition } from "remotion";
import { Intro } from "./compositions/Intro";

// Load params injected by MCP server
const params = require("../params.json");

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="Intro"
      component={Intro}
      durationInFrames={150}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={params}
    />
  );
};
