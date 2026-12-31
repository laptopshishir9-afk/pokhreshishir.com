import React from 'react';
import { motion } from 'motion/react';
import { ExternalLink, FolderGit2, Star } from 'lucide-react';
import { usePortfolioContent } from '../context/PortfolioContentContext';

export const ProjectsSection: React.FC = () => {
  const { projects } = usePortfolioContent();

  if (projects.length === 0) return null;

  return (
    <section
      id="projects"
      className="py-20 relative bg-white border-t border-sky-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mb-12 text-left">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold tracking-wide uppercase mb-3 shadow-2xs">
            <FolderGit2 className="w-3.5 h-3.5 text-blue-700" />
            <span>Projects</span>
          </div>
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-blue-950">
            Featured Projects & Builds
          </h2>
          <p className="text-slate-700 text-sm sm:text-base mt-2 font-normal">
            Projects I am building, exploring, and improving along my coding journey.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {projects.map((project, idx) => (
            <motion.article
              key={project.id}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, delay: idx * 0.06 }}
              className={`rounded-3xl border p-6 flex flex-col justify-between bg-sky-50/50 hover:border-amber-400 transition-all shadow-xs hover:shadow-md ${
                project.featured ? 'border-2 border-amber-300 bg-amber-50/40' : 'border-sky-200'
              }`}
            >
              <div>
                {project.imageUrl && (
                  <div className="w-full h-44 rounded-2xl overflow-hidden border border-sky-200 bg-white mb-4">
                    <img
                      src={project.imageUrl}
                      alt={project.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white border border-sky-200 text-blue-900">
                    {project.status}
                  </span>
                  {project.featured && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-950">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                      <span>Featured</span>
                    </span>
                  )}
                </div>

                <h3 className="font-display font-extrabold text-xl text-blue-950">
                  {project.title}
                </h3>
                {project.tagline && (
                  <p className="text-xs font-semibold text-blue-700 mt-1">{project.tagline}</p>
                )}
                {project.description && (
                  <p className="text-xs text-slate-700 leading-relaxed mt-3">
                    {project.description}
                  </p>
                )}

                {project.techStack?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-4">
                    {project.techStack.map((tech) => (
                      <span
                        key={tech}
                        className="px-2.5 py-1 rounded-lg bg-white border border-sky-200 text-blue-950 text-[11px] font-bold"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {(project.liveUrl || project.repoUrl) && (
                <div className="mt-5 pt-4 border-t border-sky-200/80 flex flex-wrap gap-2">
                  {project.liveUrl && (
                    <a
                      href={project.liveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                    >
                      <span>Live Preview</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  {project.repoUrl && (
                    <a
                      href={project.repoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-sky-50 border border-sky-200 text-blue-950 text-xs font-bold transition-colors"
                    >
                      <span>Source Code</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
};
