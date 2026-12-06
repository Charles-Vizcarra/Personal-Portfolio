"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { ArrowUpRight, CodeXml } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { projects } from "@/data/projects";
import { ProjectArtwork } from "@/components/projects/ProjectArtwork";

const stackPositions = [
  { x: 0, y: 0, rotate: 0, scale: 1 },
  { x: -9, y: -3, rotate: -5, scale: 0.99 },
  { x: 9, y: -3, rotate: 5, scale: 0.99 },
  { x: -18, y: -7, rotate: -10, scale: 0.97 },
  { x: 18, y: -7, rotate: 10, scale: 0.97 },
  { x: 0, y: -12, rotate: 14, scale: 0.95 },
];

const dealColumnClasses = [
  "project-card--deal-center",
  "project-card--deal-right",
  "project-card--deal-left",
];

export function ProjectGrid() {
  const [activeCategory, setActiveCategory] = useState("All projects");
  const [isExpanded, setIsExpanded] = useState(false);
  const firstProjectLinkRef = useRef<HTMLAnchorElement>(null);
  const categories = useMemo(
    () => ["All projects", ...new Set(projects.map((project) => project.category))],
    [],
  );
  const visibleProjects =
    activeCategory === "All projects"
      ? projects
      : projects.filter((project) => project.category === activeCategory);

  useEffect(() => {
    if (isExpanded) {
      firstProjectLinkRef.current?.focus({ preventScroll: true });
    }
  }, [isExpanded]);

  return (
    <>
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.25 }}
            className="mt-8 flex flex-wrap gap-2"
            role="group"
            aria-label="Filter projects by category"
          >
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={activeCategory === category}
                onClick={() => setActiveCategory(category)}
                className={`rounded-full border px-4 py-2 text-xs font-medium transition ${
                  activeCategory === category
                    ? "border-violet-300/35 bg-violet-400/15 text-violet-100"
                    : "border-white/10 bg-white/[0.025] text-muted hover:border-white/20 hover:text-white"
                }`}
              >
                {category}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        layout
        transition={{ layout: { type: "spring", stiffness: 120, damping: 22 } }}
        className={`projects-stage ${
          isExpanded ? "projects-stage--expanded" : "projects-stage--stacked"
        }`}
      >
        <motion.div
          layout
          id="project-cards"
          aria-hidden={!isExpanded}
          inert={!isExpanded}
          className={`projects-grid ${
            isExpanded
              ? "projects-grid--expanded grid gap-5 md:grid-cols-2 lg:grid-cols-3"
              : "projects-grid--stacked"
          }`}
        >
          <AnimatePresence mode="popLayout">
            {visibleProjects.map((project, index) => {
              const stackPosition = stackPositions[index] ?? stackPositions[0];
              const dealDelay = isExpanded ? index * 0.24 : 0;
              const throwTilt = index % 2 === 0 ? -8 : 8;

              return (
                <motion.article
                  key={project.slug}
                  layout
                  initial={false}
                  animate={{
                    opacity: 1,
                    x: isExpanded ? 0 : stackPosition.x,
                    y: isExpanded ? [0, -12, 0] : stackPosition.y,
                    rotate: isExpanded
                      ? [stackPosition.rotate, stackPosition.rotate + throwTilt, 0]
                      : stackPosition.rotate,
                    scale: isExpanded
                      ? [stackPosition.scale, 1.025, 1]
                      : stackPosition.scale,
                  }}
                  whileHover={isExpanded ? { y: -4 } : undefined}
                  exit={{ opacity: 0, scale: 0.94 }}
                  transition={{
                    type: "spring",
                    stiffness: 72,
                    damping: 18,
                    mass: 1.1,
                    delay: dealDelay,
                    layout: {
                      type: "spring",
                      stiffness: 72,
                      damping: 18,
                      mass: 1.1,
                      delay: dealDelay,
                    },
                    rotate: {
                      duration: 1.05,
                      ease: [0.22, 1, 0.36, 1],
                      delay: dealDelay,
                    },
                    y: {
                      duration: 0.95,
                      ease: [0.22, 1, 0.36, 1],
                      delay: dealDelay,
                    },
                    scale: {
                      duration: 0.85,
                      ease: "easeOut",
                      delay: dealDelay,
                    },
                    opacity: { duration: 0.25 },
                  }}
                  style={isExpanded ? undefined : { zIndex: projects.length - index }}
                  className={`project-card surface-card group flex h-full flex-col overflow-hidden rounded-3xl ${
                    isExpanded
                      ? dealColumnClasses[index % dealColumnClasses.length]
                      : "project-card--stacked"
                  }`}
                >
                  <Link
                    ref={index === 0 ? firstProjectLinkRef : undefined}
                    href={`/projects/${project.slug}`}
                    className="project-card-art block overflow-hidden"
                    aria-label={`View ${project.title} project details`}
                  >
                    <ProjectArtwork project={project} />
                  </Link>
                  {isExpanded ? (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35, delay: dealDelay + 0.8 }}
                      className="flex flex-1 flex-col p-5 sm:p-6"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-violet-300">
                              {project.category}
                            </p>
                            {project.period && (
                              <span className="text-[0.65rem] text-muted/80">
                                {project.period}
                              </span>
                            )}
                          </div>
                          <h3 className="mt-2 text-xl font-semibold tracking-tight text-white">
                            {project.title}
                          </h3>
                        </div>
                        <Link
                          href={`/projects/${project.slug}`}
                          aria-label={`Open ${project.title} details`}
                          className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 text-muted transition hover:border-violet-200/40 hover:text-white"
                        >
                          <ArrowUpRight size={16} aria-hidden="true" />
                        </Link>
                      </div>

                      <p className="mt-3 flex-1 text-sm leading-6 text-muted">
                        {project.description}
                      </p>

                      <div className="mt-5 flex flex-wrap gap-2">
                        {project.technologies.map((technology) => (
                          <span
                            key={technology}
                            className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[0.68rem] text-slate-300"
                          >
                            {technology}
                          </span>
                        ))}
                      </div>

                      <div className="mt-5 flex items-center gap-4 border-t border-white/[0.08] pt-4">
                        <Link
                          href={`/projects/${project.slug}`}
                          className="text-xs font-medium text-violet-200 transition hover:text-white"
                        >
                          Explore project
                        </Link>
                        {project.github && (
                          <a
                            href={project.github}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-white"
                          >
                            <CodeXml size={14} aria-hidden="true" />
                            Source
                          </a>
                        )}
                      </div>
                    </motion.div>
                  ) : (
                    <div className="project-card-stack-summary">
                      {index === 0 && (
                        <>
                          <h3 className="text-xl font-semibold tracking-tight text-white">
                            {project.title}
                          </h3>
                          <p className="text-sm leading-6 text-muted">
                            {project.description}
                          </p>
                        </>
                      )}
                    </div>
                  )}
                </motion.article>
              );
            })}
          </AnimatePresence>
        </motion.div>

        <AnimatePresence>
          {!isExpanded && (
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setIsExpanded(true)}
              aria-label="Spread out the project cards"
              aria-controls="project-cards"
              aria-expanded={false}
              className="project-deck-trigger"
            >
              <span className="sr-only">
                Click to display all {projects.length} project cards.
              </span>
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>

      <AnimatePresence initial={false}>
        {!isExpanded && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="project-deck-hint"
          >
            Click the stack to explore
          </motion.p>
        )}
      </AnimatePresence>
    </>
  );
}
