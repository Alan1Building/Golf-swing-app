import CloudProvider from './ui/CloudProvider'
import Workspace from './ui/Workspace'
import WorkspaceProvider from './ui/WorkspaceProvider'

export default function App() {
  return (
    <WorkspaceProvider>
      <CloudProvider>
        <Workspace />
      </CloudProvider>
    </WorkspaceProvider>
  )
}
