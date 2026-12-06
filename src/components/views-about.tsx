"use client";

import React from "react";
import Link from "next/link";
import {
  Sparkles,
  Layers,
  BookOpen,
  ShieldCheck,
  Cpu,
  Globe,
  Radio,
  BarChart2,
  ArrowRight,
  Wrench,
  TrendingUp,
  ExternalLink,
} from "lucide-react";

export function AboutMainView() {
  return (
    <div className="about-main-container">
      {/* 1. Hero Section */}
      <section className="about-v2-hero" aria-label="About NeuBench">
        <div className="about-v2-kicker">
          <Sparkles size={14} className="about-v2-kicker-icon" />
          <span>Independent Intelligence Archive</span>
        </div>
        <h1 className="about-v2-title">
          Documenting the arc of <span className="about-v2-title-gradient">artificial intelligence.</span>
        </h1>
        <p className="about-v2-lede">
          NeuBench brings AI research, products, models, and policy developments into a searchable,
          date-based index with links to their sources.
        </p>
      </section>

      {/* 2. Key Metrics Grid */}
      <section className="about-v2-stats" aria-label="NeuBench at a glance">
        <div className="about-v2-stat-card">
          <div className="about-v2-stat-value">6 Pillars</div>
          <div className="about-v2-stat-label">Systematic Taxonomy</div>
          <div className="about-v2-stat-desc">
            Categories include Models, Products, Research, Policy, Business, and Dev Tools.
          </div>
        </div>
        <div className="about-v2-stat-card">
          <div className="about-v2-stat-value">Source links</div>
          <div className="about-v2-stat-label">Check the original context</div>
          <div className="about-v2-stat-desc">
            Stories include links to cited publishers or research sources when available.
          </div>
        </div>
        <div className="about-v2-stat-card">
          <div className="about-v2-stat-value">Date-based index</div>
          <div className="about-v2-stat-label">Browse earlier coverage</div>
          <div className="about-v2-stat-desc">
            Explore stories using the dates and metadata recorded for each entry.
          </div>
        </div>
        <div className="about-v2-stat-card">
          <div className="about-v2-stat-value">Editorial context</div>
          <div className="about-v2-stat-label">Summaries and significance</div>
          <div className="about-v2-stat-desc">
            Entries may include concise summaries and context alongside source links.
          </div>
        </div>
      </section>

      {/* 3. Purpose & Signal vs Noise */}
      <section className="about-v2-section" aria-label="Our Mission">
        <div className="about-v2-section-head">
          <span className="about-v2-section-kicker">Core Mission</span>
          <h2 className="about-v2-section-title">The signal vs. noise problem</h2>
          <p className="about-v2-section-subtitle">
            AI developments are spread across research publications, product updates, and policy reports.
            NeuBench brings these stories together in a searchable timeline.
          </p>
        </div>

        <div className="about-v2-pillars-grid">
          <div className="about-v2-card">
            <div className="about-v2-card-icon">
              <Layers size={22} />
            </div>
            <h3 className="about-v2-card-title">Chronological Continuum</h3>
            <p className="about-v2-card-text">
              NeuBench organizes developments into an interactive timeline that can be explored by date and topic.
            </p>
          </div>

          <div className="about-v2-card">
            <div className="about-v2-card-icon">
              <BookOpen size={22} />
            </div>
            <h3 className="about-v2-card-title">Objective Context</h3>
            <p className="about-v2-card-text">
              Summaries and significance notes provide context; source links let readers review the underlying
              announcement or research.
            </p>
          </div>

          <div className="about-v2-card">
            <div className="about-v2-card-icon">
              <ShieldCheck size={22} />
            </div>
            <h3 className="about-v2-card-title">Source Attribution</h3>
            <p className="about-v2-card-text">
              Stories include source links when available, so readers can check claims against the cited publisher
              or research publication.
            </p>
          </div>
        </div>
      </section>

      {/* 4. Taxonomy & Pillars */}
      <section className="about-v2-section" aria-label="Taxonomy">
        <div className="about-v2-section-head">
          <span className="about-v2-section-kicker">Taxonomy</span>
          <h2 className="about-v2-section-title">Six Foundational Intelligence Vectors</h2>
          <p className="about-v2-section-subtitle">
            Stories are organized into six categories to support browsing and filtering:
          </p>
        </div>

        <div className="about-v2-vectors-grid">
          <div className="about-v2-vector-card">
            <div className="about-v2-vector-header">
              <Cpu size={16} className="about-v2-vector-icon" />
              <span className="about-v2-vector-badge">Models</span>
            </div>
            <h3 className="about-v2-vector-title">Frontier &amp; Open Weight Architectures</h3>
            <p className="about-v2-vector-desc">
              Major foundation model checkpoints, mixture-of-experts breakthroughs, context-window expansions,
              and open-weights releases (GPT, Gemini, Claude, Llama, DeepSeek, Qwen).
            </p>
          </div>

          <div className="about-v2-vector-card">
            <div className="about-v2-vector-header">
              <Globe size={16} className="about-v2-vector-icon" />
              <span className="about-v2-vector-badge">Products</span>
            </div>
            <h3 className="about-v2-vector-title">Applied Platforms &amp; Autonomous Agents</h3>
            <p className="about-v2-vector-desc">
              Enterprise platforms, autonomous agent runtimes, consumer assistants, and specialized vertical software
              bringing frontier models into high-throughput production.
            </p>
          </div>

          <div className="about-v2-vector-card">
            <div className="about-v2-vector-header">
              <Radio size={16} className="about-v2-vector-icon" />
              <span className="about-v2-vector-badge">Research</span>
            </div>
            <h3 className="about-v2-vector-title">Scientific Milestones &amp; Methodologies</h3>
            <p className="about-v2-vector-desc">
              Peer-reviewed breakthroughs, post-training paradigms, mechanistic interpretability, reinforcement learning,
              and domain breakthroughs in biology, mathematics, and physics.
            </p>
          </div>

          <div className="about-v2-vector-card">
            <div className="about-v2-vector-header">
              <ShieldCheck size={16} className="about-v2-vector-icon" />
              <span className="about-v2-vector-badge">Policy &amp; Safety</span>
            </div>
            <h3 className="about-v2-vector-title">Governance, Treaties &amp; Compute Geopolitics</h3>
            <p className="about-v2-vector-desc">
              Global regulatory frameworks (EU AI Act, Executive Orders), export restrictions on advanced silicon,
              frontier safety protocols, and liability precedents.
            </p>
          </div>

          <div className="about-v2-vector-card">
            <div className="about-v2-vector-header">
              <TrendingUp size={16} className="about-v2-vector-icon" />
              <span className="about-v2-vector-badge">Business</span>
            </div>
            <h3 className="about-v2-vector-title">Capital Allocation &amp; Compute Economics</h3>
            <p className="about-v2-vector-desc">
              Strategic capital rounds, hyperscaler compute commitments, data center infrastructure, M&amp;A activity,
              and changing market valuations across the ecosystem.
            </p>
          </div>

          <div className="about-v2-vector-card">
            <div className="about-v2-vector-header">
              <Wrench size={16} className="about-v2-vector-icon" />
              <span className="about-v2-vector-badge">Dev Tools &amp; Infra</span>
            </div>
            <h3 className="about-v2-vector-title">Tooling, Orchestration &amp; Frameworks</h3>
            <p className="about-v2-vector-desc">
              Inference engines, quantization tools, agent SDKs, fine-tuning libraries, and evaluation harnesses
              powering modern AI engineering workflows.
            </p>
          </div>
        </div>
      </section>

      {/* 5. Navigation Call to Action */}
      <section className="about-v2-cta" aria-label="Explore NeuBench">
        <h2 className="about-v2-cta-title">Explore NeuBench</h2>
        <p className="about-v2-cta-text">
          Browse recent dispatches, compare benchmark results, or see which stories the community is upvoting.
        </p>
        <div className="about-v2-cta-buttons">
          <Link href="/latest" className="about-v2-btn-primary">
            <Sparkles size={15} />
            <span>Browse Latest Stories</span>
          </Link>
          <Link href="/benchmarks" className="about-v2-btn-secondary">
            <BarChart2 size={15} />
            <span>Benchmark Comparator</span>
            <ArrowRight size={13} />
          </Link>
          <Link href="/connect" className="about-v2-btn-secondary">
            <span>Feedback &amp; Connect</span>
            <ExternalLink size={13} />
          </Link>
        </div>
      </section>
    </div>
  );
}
