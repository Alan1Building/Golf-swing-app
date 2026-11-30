import Workspace from './ui/Workspace'
import WorkspaceProvider from './ui/WorkspaceProvider'

export default function App() {
  return (
    <WorkspaceProvider>
      <Workspace />
    </WorkspaceProvider>
  )
}
