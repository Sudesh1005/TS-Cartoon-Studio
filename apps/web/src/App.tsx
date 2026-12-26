import { useProject } from "./store/project";
import Dashboard from "./components/dashboard/Dashboard";
import StudioLayout from "./components/layout/StudioLayout";

export default function App() {
  const hasProject = useProject((s) => s.project !== null);
  return hasProject ? <StudioLayout /> : <Dashboard />;
}
