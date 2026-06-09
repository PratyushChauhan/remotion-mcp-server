import { Composition } from "remotion";
import { DataKinetic } from "./compositions/DataKinetic";

const params = require("../params.json");

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="DataKinetic"
      component={DataKinetic}
      durationInFrames={240}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={params}
    />
  );
};
