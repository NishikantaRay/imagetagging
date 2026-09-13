# C — Further Reading

*Appendix*

Short list. Everything here is worth your time; nothing is filler.

---

## Start here

**fast.ai — Practical Deep Learning for Coders** · free · course.fast.ai
Top-down: you train working models in lesson one and learn the theory as you need it. The
best match for how this course is structured, and the best use of your first serious block
of learning time.

**Andrej Karpathy — "A Recipe for Training Neural Networks"**
One blog post. Mostly about not fooling yourself, which is most of applied ML. Read it
before your first training run and again after your first confusing result.

## Reference while building

**scikit-learn: Model Evaluation and Probability Calibration** · scikit-learn.org
Precise, short, directly applicable. The calibration page is the practical companion to
Lesson 10, and the implementations are ready to use.

**open_clip** · github.com/mlfoundations/open_clip
Your embedding library. The README's model/pretrained table is what you consult when
choosing a backbone.

**Hugging Face PEFT docs** · huggingface.co/docs/peft
The LoRA implementation from Lesson 17, with working examples.

**Anthropic API docs — Tool Use and Vision** · docs.anthropic.com
The mechanics behind the schema-constrained labeler in Lesson 11.

## Papers worth reading

Read the abstract and figures; skip the math unless it interests you.

**"Learning Transferable Visual Models From Natural Language Supervision"** (CLIP, 2021)
Why image-text pretraining produces embeddings that transfer. The foundation of your
architecture.

**"Sigmoid Loss for Language Image Pre-Training"** (SigLIP, 2023)
What SigLIP changed and why it beats CLIP at comparable size.

**"On Calibration of Modern Neural Networks"** (2017)
The paper that established that networks are systematically overconfident, and introduced
temperature scaling. Directly underpins Lesson 10 — read this one properly.

**"LoRA: Low-Rank Adaptation of Large Language Models"** (2021)
The method from Lesson 17. The core idea is in the first three pages.

**"Deep Learning is Not All You Need"-style data-centric work** — search Andrew Ng's
data-centric AI talks. The empirical case that label quality beats model work at your scale.

## Practice

**Kaggle Fashion Product Images** — your working dataset.

**DeepFashion / DeepFashion2** — richer attribute annotations. Request access early; it
takes time.

**Papers with Code — Fashion Attribute Recognition** — current benchmarks, if you want to
know what the frontier looks like.

## Adjacent, for later

**Designing Data-Intensive Applications** (Kleppmann) — the batch job system in Lesson 19 is
a distributed systems problem. This is the book.

**Rules of Machine Learning** (Google) — 43 rules from production ML. Rules 1–10 are worth
reading before you write anything.

## What to skip

**Math-first deep learning courses**, unless you want the theory for its own sake. You're
building a system, not deriving backprop.

**Training-from-scratch tutorials** — MNIST, CIFAR. You'll never train a backbone from
scratch. Time better spent on evaluation and data quality.

**Vector database comparisons.** pgvector, Lesson 12. Move on.

**Prompt engineering courses.** Lesson 11 covers what you need: schema constraints,
definitions in the prompt, permit `unknown`.

---

## The one-paragraph version

If you read nothing else: Karpathy's recipe post, the calibration paper, and scikit-learn's
model evaluation page. Those three cover the ideas most likely to save you weeks — not
fooling yourself, making confidence mean something, and measuring honestly.

---

Previous: [B — Environment Setup](B-setup.md) · Back to [Course Index](README.md)
