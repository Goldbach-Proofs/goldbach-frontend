import { Github } from '../content/Icons'
import { repository, tr } from '../js/config.mjs'

export function RepositoryLink() {
  const label = tr('在 GitHub 上查看 goldbach-proofs 仓库', 'View goldbach-proofs on GitHub')
  return (
    <a
      href={repository}
      className="repository-link util-icon"
      aria-label={label}
      title={label}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Github />
    </a>
  )
}
